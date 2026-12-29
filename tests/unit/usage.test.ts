import { describe, expect, it } from "vitest";
import { parseImport } from "@/lib/import/parse";
import { readAllUsage, USAGE_ADAPTERS } from "@/lib/usage";
import { buildManualUsageReport, isoToTaipeiLocal, toTaipeiIso } from "@/lib/usage/manualReport";

describe("usage adapters", () => {
  it("五個服務各一個 adapter,順序固定", () => {
    expect(USAGE_ADAPTERS.map((a) => a.service)).toEqual([
      "Claude Pro",
      "Gemini Pro",
      "Antigravity",
      "Grok Premium",
      "Google AI Studio",
    ]);
    expect(USAGE_ADAPTERS.map((a) => a.mode)).toEqual(["auto", "manual", "auto", "manual", "manual"]);
    expect(USAGE_ADAPTERS.every((a) => a.whereToCheck.length > 0)).toBe(true);
  });

  it("沒有匯入過 → 全部無資料(不猜);Claude 與 Antigravity 仍標自動", async () => {
    const u = await readAllUsage([], new Date());
    expect(u.every((x) => x.usedPct === null && x.asOf === null)).toBe(true);
    expect(u.find((x) => x.service === "Antigravity")?.source).toBe("auto");
    expect(u.find((x) => x.service === "Claude Pro")?.source).toBe("auto");
    expect(u.find((x) => x.service === "Gemini Pro")?.source).toBe("manual");
  });

  it("舊的 ai_usage 沒有 5 小時欄位仍可匯入;Antigravity 與 Grok auto 可帶新欄位", async () => {
    const old = parseImport(
      JSON.stringify({
        schema: "aiwr/v1",
        bot: "manual",
        generated_at: "2026-11-20T21:00:00+08:00",
        ai_usage: [{ service: "Claude Pro", used_pct: 40, source: "manual", as_of: "2026-11-20T21:00:00+08:00" }],
      }),
    );
    expect(old.ok).toBe(true);
    const next = parseImport(
      JSON.stringify({
        schema: "aiwr/v1",
        bot: "用量收集",
        generated_at: "2026-12-03T18:00:00+08:00",
        ai_usage: [
          {
            service: "Antigravity",
            used_pct: 20,
            reset_at: "2026-12-08T13:39:46Z",
            used_pct_5h: 0,
            reset_at_5h: "2026-12-03T15:19:40Z",
            source: "auto",
            as_of: "2026-12-03T18:00:00+08:00",
          },
          {
            service: "Grok Premium",
            used_pct: 12,
            source: "auto",
            note: "只含 Grok Bot,不含完整 Premium",
            as_of: "2026-12-03T18:00:00+08:00",
          },
        ],
      }),
    );
    expect(next.ok).toBe(true);
    const usage = await readAllUsage(next.blocks[0].items, new Date("2026-12-03T10:00:00Z"));
    expect(usage.find((x) => x.service === "Antigravity")).toMatchObject({
      usedPct: 20,
      usedPct5h: 0,
      resetAt: "2026-12-08T13:39:46Z",
      resetAt5h: "2026-12-03T15:19:40Z",
      source: "auto",
    });
    expect(usage.find((x) => x.service === "Grok Premium")).toMatchObject({ usedPct: 12, source: "auto" });
    expect(usage.find((x) => x.service === "Claude Pro")?.usedPct5h).toBeNull();
    const unknown = parseImport(
      JSON.stringify({
        schema: "aiwr/v1",
        bot: "a",
        generated_at: "2026-12-03T00:00:00Z",
        ai_usage: [{ service: "Not A Service", used_pct: 1, as_of: "2026-12-03T00:00:00Z" }],
      }),
    );
    expect(unknown.ok).toBe(false);
  });
});

describe("手動更新表單 → JSON", () => {
  const now = new Date("2026-11-22T06:30:00Z");

  it("時間轉成台北時間並帶時區", () => {
    expect(toTaipeiIso(now)).toBe("2026-11-22T14:30:00+08:00");
    expect(isoToTaipeiLocal("2026-11-22T06:30:00Z")).toBe("2026-11-22T14:30");
    expect(isoToTaipeiLocal(null)).toBe("");
  });

  it("產生的內容可以通過匯入檢查,數值正確", async () => {
    const text = buildManualUsageReport(
      [
        { service: "Claude Pro", usedPct: 42.5, resetLocal: "2026-11-23T03:00", note: " 備註 " },
        { service: "Grok Premium", usedPct: null, resetLocal: "", note: "" },
      ],
      now,
    );
    const r = parseImport(text);
    expect(r.ok).toBe(true);
    const items = r.blocks[0].items;
    expect(items.map((i) => i.key)).toEqual(["Claude Pro", "Grok Premium"]);
    const usage = await readAllUsage(items, now);
    expect(usage[0]).toMatchObject({ usedPct: 42.5, resetAt: "2026-11-23T03:00:00+08:00", note: "備註", asOf: "2026-11-22T14:30:00+08:00" });
    expect(usage[3].usedPct).toBeNull(); // Grok 有填但沒有數字
    expect(usage[1].asOf).toBeNull(); // Gemini 沒填 → 無資料
    expect(usage[2].asOf).toBeNull(); // Antigravity 沒填 → 無資料
  });
});
