import { describe, expect, it } from "vitest";
import { parseImport } from "@/lib/import/parse";
import { handleIngest } from "@/lib/ingest/handle";
import { buildReport, findWindows } from "../../scripts/claude-usage/lib.mjs";

// 數字全是 DEMO
const now = new Date("2026-12-28T04:00:00Z");
const FIVE = Date.parse("2026-12-28T05:20:00Z") / 1000;
const WEEK = Date.parse("2027-01-03T19:00:00Z") / 1000;
const windows = (over: Record<string, unknown> = {}) => ({
  five_hour: { utilization: 0.06, resetsAt: FIVE, status: "allowed" },
  seven_day: { utilization: 0.58, resetsAt: WEEK, status: "allowed" },
  ...over,
});
const line = (w: unknown) => JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: w } });

describe("findWindows", () => {
  it("略過別的事件和壞掉的行,取最後一筆", () => {
    const out = [
      '{"type":"system"}',
      '壞掉的行 rate_limit_event {',
      line(windows({ seven_day: { utilization: 0.1, resetsAt: WEEK } })),
      JSON.stringify({ type: "assistant", text: "rate_limit_event" }),
      line(windows()),
      "",
    ].join("\n");
    expect(findWindows(out)).toEqual(windows());
  });

  it("沒有額度資料回 null", () => {
    expect(findWindows("")).toBeNull();
    expect(findWindows(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "allowed" } }))).toBeNull();
  });
});

describe("buildReport", () => {
  it("轉成可以匯入的 Claude Pro 額度,時間是台北時間", () => {
    const report = buildReport(windows(), now);
    expect(report.ai_usage).toEqual([
      {
        service: "Claude Pro",
        used_pct: 58,
        reset_at: "2027-01-04T03:00:00+08:00",
        used_pct_5h: 6,
        reset_at_5h: "2026-12-28T13:20:00+08:00",
        source: "auto",
        as_of: "2026-12-28T12:00:00+08:00",
      },
    ]);
    expect(parseImport(JSON.stringify(report)).ok).toBe(true);
  });

  it("沒有 5 小時額度就不寫那兩欄;超過上限一點算 100%", () => {
    const [u] = buildReport(windows({ five_hour: undefined, seven_day: { utilization: 1.02, resetsAt: WEEK } }), now).ai_usage;
    expect(u.used_pct).toBe(100);
    expect(u).not.toHaveProperty("used_pct_5h");
  });

  it.each([
    ["沒有額度", null],
    ["沒有每週額度", windows({ seven_day: undefined })],
    ["沒有百分比(舊版 CLI)", windows({ seven_day: { resetsAt: WEEK } })],
    ["單位變成 0–100", windows({ seven_day: { utilization: 58, resetsAt: WEEK } })],
    ["負數", windows({ seven_day: { utilization: -0.1, resetsAt: WEEK } })],
    ["重置時間變成毫秒", windows({ seven_day: { utilization: 0.5, resetsAt: WEEK * 1000 } })],
    ["重置時間是文字", windows({ seven_day: { utilization: 0.5, resetsAt: "soon" } })],
    ["5 小時格式壞掉", windows({ five_hour: { utilization: "6%", resetsAt: FIVE } })],
  ])("%s → 丟錯,不猜", (_name, w) => {
    expect(() => buildReport(w, now)).toThrow();
  });
});

describe("額度專用 token(USAGE_INGEST_TOKEN)", () => {
  const env = { INGEST_TOKEN: "unit-full", TASKS_INGEST_TOKEN: "unit-tasks", USAGE_INGEST_TOKEN: "unit-usage" };
  const usage = buildReport(windows(), now);
  const summary = { schema: "aiwr/v1", bot: "demo", generated_at: "2026-12-28T12:00:00+08:00", summary: { text: "DEMO", as_of: "2026-12-28T12:00:00+08:00" } };
  const send = async (body: unknown, token: string, e: Record<string, string> = env) => {
    const written: string[] = [];
    const res = await handleIngest(
      { method: "POST", authorization: `Bearer ${token}`, body: JSON.stringify(body), contentLengthHeader: null },
      e,
      { dbConfigured: () => true, latestItems: async () => null, write: async (raw) => void written.push(raw) },
    );
    return { status: res.status, writes: written.length };
  };

  it("可以寫額度;單獨設定這一把也可以", async () => {
    expect(await send(usage, "unit-usage")).toEqual({ status: 200, writes: 1 });
    expect(await send(usage, "unit-usage", { USAGE_INGEST_TOKEN: "unit-usage" })).toEqual({ status: 200, writes: 1 });
  });

  it("不能寫其他資料,混在一起也整批拒絕", async () => {
    expect(await send(summary, "unit-usage")).toEqual({ status: 403, writes: 0 });
    expect(await send([usage, summary], "unit-usage")).toEqual({ status: 403, writes: 0 });
  });

  it("任務專用 token 不能寫額度;沒設定額度 token 時這把無效", async () => {
    expect(await send(usage, "unit-tasks")).toEqual({ status: 403, writes: 0 });
    expect(await send(usage, "unit-usage", { INGEST_TOKEN: "unit-full" })).toEqual({ status: 401, writes: 0 });
  });
});
