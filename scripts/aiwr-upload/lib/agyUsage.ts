/**
 * 把官方 CLI `agy usage --json` 轉成一筆 aiwr/v1 的 ai_usage(服務 Antigravity)。
 * 純函式:缺欄位或結構變了就回錯誤,不補、不猜。
 *
 * - gemini-weekly → used_pct / reset_at(卡片主數字,週額度)
 * - gemini-5h → used_pct_5h / reset_at_5h
 * - 已用 % = (1 - remaining_fraction) × 100,先夾在 0–100,再四捨五入到整數
 * - reset_time 若是 1970 年或 unix epoch(含更早),代表這個桶還沒用過,不寫重置時間
 * - 桶完全沒用過(remaining_fraction ≥ 1)時,agy 會省略 reset_time(2026-12-28 查明),同樣不寫重置時間;
 *   用過卻沒有 reset_time 仍算錯誤
 * - 3p 桶(Claude and GPT models)不另開卡片;換算後已用 > 0 才寫進 note
 */

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const GROUPS = {
  "Gemini Models": {
    "gemini-weekly": "weekly",
    "gemini-5h": "5h",
  },
  "Claude and GPT models": {
    "3p-weekly": "weekly",
    "3p-5h": "5h",
  },
} as const;

export type AgyUsageItem = {
  service: "Antigravity";
  used_pct: number;
  reset_at?: string;
  used_pct_5h: number;
  reset_at_5h?: string;
  source: "auto";
  note?: string;
  as_of: string;
};

export type AgyParseResult = { ok: true; item: AgyUsageItem } | { ok: false; error: string };

function toTaipeiIso(d: Date): string {
  const t = new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 19);
  return `${t}+08:00`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** (1 - remaining) × 100,夾在 0–100,四捨五入到整數。remaining 不是有限數字時由呼叫端擋下。 */
export function fractionToUsedPct(remaining: number): number {
  const pct = (1 - remaining) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)));
}

type BucketReading = { usedPct: number; reset?: string };

function readReset(raw: unknown, label: string): { ok: true; reset?: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: `${label} 的 reset_time 不是文字` };
  const s = raw.trim();
  if (!ISO.test(s) || Number.isNaN(Date.parse(s))) return { ok: false, error: `${label} 的 reset_time 不是有效時間` };
  const t = Date.parse(s);
  // 1970 / unix epoch(以及更早)代表這個桶還沒用過,不能當成重置時間。
  if (t <= 0 || s.startsWith("1970-")) return { ok: true };
  return { ok: true, reset: s };
}

function readBucket(
  raw: unknown,
  id: string,
  window: string,
): { ok: true; reading: BucketReading } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: `${id} 不是物件` };
  if (raw.window !== window) return { ok: false, error: `${id} 的 window 應為 ${window}` };
  if (typeof raw.remaining_fraction !== "number" || !Number.isFinite(raw.remaining_fraction)) {
    return { ok: false, error: `${id} 缺少 remaining_fraction` };
  }
  const unusedWithoutReset = raw.remaining_fraction >= 1 && raw.reset_time == null;
  if (unusedWithoutReset) return { ok: true, reading: { usedPct: 0 } };
  const reset = readReset(raw.reset_time, id);
  if (!reset.ok) return reset;
  return { ok: true, reading: { usedPct: fractionToUsedPct(raw.remaining_fraction), reset: reset.reset } };
}

function readGroup(
  raw: unknown,
  name: string,
  expected: Record<string, string>,
): { ok: true; buckets: Record<string, BucketReading> } | { ok: false; error: string } {
  if (!isRecord(raw) || raw.name !== name) return { ok: false, error: `缺少群組「${name}」` };
  if (!Array.isArray(raw.buckets)) return { ok: false, error: `群組「${name}」缺少 buckets` };
  const expectedIds = Object.keys(expected);
  if (raw.buckets.length !== expectedIds.length) {
    return { ok: false, error: `群組「${name}」的 bucket 數量應為 ${expectedIds.length}` };
  }
  const buckets: Record<string, BucketReading> = {};
  for (const bucket of raw.buckets) {
    if (!isRecord(bucket) || typeof bucket.id !== "string") {
      return { ok: false, error: `群組「${name}」有無法辨識的 bucket` };
    }
    const window = expected[bucket.id];
    if (!window) return { ok: false, error: `群組「${name}」有未預期的 bucket:${bucket.id}` };
    if (buckets[bucket.id]) return { ok: false, error: `群組「${name}」的 ${bucket.id} 重複` };
    const reading = readBucket(bucket, bucket.id, window);
    if (!reading.ok) return reading;
    buckets[bucket.id] = reading.reading;
  }
  return { ok: true, buckets };
}

export function parseAgyUsage(input: unknown, now: Date): AgyParseResult {
  if (!isRecord(input)) return { ok: false, error: "agy 輸出不是物件" };
  if (input.status !== "SUCCESS") return { ok: false, error: "agy status 不是 SUCCESS" };
  if (!isRecord(input.command) || input.command.name !== "usage") return { ok: false, error: "agy command 不是 usage" };
  const data = input.command.data;
  if (!isRecord(data) || !Array.isArray(data.groups)) return { ok: false, error: "agy 缺少 groups" };

  const names = Object.keys(GROUPS);
  if (data.groups.length !== names.length) return { ok: false, error: `groups 數量應為 ${names.length}` };
  const byName = new Map<string, unknown>();
  for (const group of data.groups) {
    if (!isRecord(group) || typeof group.name !== "string") return { ok: false, error: "有無法辨識的 group" };
    if (!(group.name in GROUPS)) return { ok: false, error: `有未預期的 group:${group.name}` };
    if (byName.has(group.name)) return { ok: false, error: `group「${group.name}」重複` };
    byName.set(group.name, group);
  }

  const gemini = readGroup(byName.get("Gemini Models"), "Gemini Models", GROUPS["Gemini Models"]);
  if (!gemini.ok) return gemini;
  const third = readGroup(byName.get("Claude and GPT models"), "Claude and GPT models", GROUPS["Claude and GPT models"]);
  if (!third.ok) return third;

  const weekly = gemini.buckets["gemini-weekly"];
  const five = gemini.buckets["gemini-5h"];
  const thirdWeekly = third.buckets["3p-weekly"];
  const thirdFive = third.buckets["3p-5h"];
  const noteParts: string[] = [];
  if (thirdWeekly.usedPct > 0) noteParts.push(`週已用 ${thirdWeekly.usedPct}%`);
  if (thirdFive.usedPct > 0) noteParts.push(`5 小時已用 ${thirdFive.usedPct}%`);

  return {
    ok: true,
    item: {
      service: "Antigravity",
      used_pct: weekly.usedPct,
      ...(weekly.reset ? { reset_at: weekly.reset } : {}),
      used_pct_5h: five.usedPct,
      ...(five.reset ? { reset_at_5h: five.reset } : {}),
      source: "auto",
      ...(noteParts.length ? { note: `Claude and GPT models ${noteParts.join("、")}(沒有獨立卡片)` } : {}),
      as_of: toTaipeiIso(now),
    },
  };
}
