/**
 * 把 Claude Code 的 rate_limit_event 轉成一份 aiwr/v1 回報(服務 Claude Pro)。
 * 純函式:缺欄位或格式變了就丟錯,不補、不猜。
 *
 * 來源是 `claude -p --output-format stream-json` 的輸出,其中一行像這樣(DEMO 數字):
 *   {"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{
 *     "five_hour":{"utilization":0.06,"resetsAt":1798435200},
 *     "seven_day":{"utilization":0.01,"resetsAt":1799002800}}}}
 * utilization 是已用比例(0–1),resetsAt 是 unix 秒。這個格式沒有正式文件,以後可能會變。
 */

export const BOT = "Claude 用量";

const HOUR = 3_600_000;
const WINDOWS = {
  seven_day: { label: "每週額度", maxMs: 7 * 24 * HOUR },
  five_hour: { label: "5 小時額度", maxMs: 5 * HOUR },
};

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Date → 台北時間 ISO(帶 +08:00) */
export function toTaipeiIso(d) {
  return `${new Date(d.getTime() + 8 * HOUR).toISOString().slice(0, 19)}+08:00`;
}

/** 取輸出裡最後一個帶額度的 rate_limit_event;不是 JSON 的行略過。沒有就回 null。 */
export function findWindows(streamJson) {
  let found = null;
  for (const line of streamJson.split("\n")) {
    if (!line.includes("rate_limit_event")) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(event) || event.type !== "rate_limit_event") continue;
    const windows = isRecord(event.rate_limit_info) ? event.rate_limit_info.unifiedWindows : undefined;
    if (isRecord(windows)) found = windows;
  }
  return found;
}

function readWindow(windows, id, now) {
  const { label, maxMs } = WINDOWS[id];
  const w = windows[id];
  if (!isRecord(w)) throw new Error(`${label}:沒有這個欄位`);
  const u = w.utilization;
  if (typeof u !== "number" || !Number.isFinite(u) || u < 0) throw new Error(`${label}:utilization 不是有效數字`);
  // 超過上限一點點算用完;差太多代表單位變了(例如改成 0–100),不猜。
  if (u > 1.5) throw new Error(`${label}:utilization 超出預期範圍,格式可能變了`);
  const resetMs = typeof w.resetsAt === "number" ? w.resetsAt * 1000 : NaN;
  const ahead = resetMs - now.getTime();
  if (!Number.isFinite(ahead) || ahead < -HOUR || ahead > maxMs + HOUR) {
    throw new Error(`${label}:resetsAt 不在合理範圍,格式可能變了`);
  }
  return { usedPct: Math.round(Math.min(1, u) * 100), resetAt: toTaipeiIso(new Date(resetMs)) };
}

/** 每週額度一定要有;5 小時額度沒有這個欄位時就不寫。 */
export function buildReport(windows, now) {
  if (!windows) throw new Error("輸出裡沒有額度資料(可能不是用 Pro / Max 方案登入,或格式變了)");
  const week = readWindow(windows, "seven_day", now);
  const five = windows.five_hour == null ? null : readWindow(windows, "five_hour", now);
  const asOf = toTaipeiIso(now);
  return {
    schema: "aiwr/v1",
    bot: BOT,
    generated_at: asOf,
    ai_usage: [
      {
        service: "Claude Pro",
        used_pct: week.usedPct,
        reset_at: week.resetAt,
        ...(five ? { used_pct_5h: five.usedPct, reset_at_5h: five.resetAt } : {}),
        source: "auto",
        as_of: asOf,
      },
    ],
  };
}
