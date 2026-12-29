import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuotaStrip } from "@/components/home/QuotaStrip";
import type { AiUsage } from "@/lib/types";

// 數字全是 DEMO
const now = new Date("2026-12-28T04:00:00Z");
const html = (resetAt5h: string | null) => {
  const u: AiUsage = { service: "Claude Pro", usedPct: 58, resetAt: null, usedPct5h: 6, resetAt5h, source: "auto", bot: "b", asOf: "2026-12-28T03:00:00Z" };
  return renderToStaticMarkup(createElement(QuotaStrip, { items: [u], now }));
};

describe("首頁額度的 5 小時桶", () => {
  it("還沒重置才顯示;重置過的舊數字不顯示,每週數字照常", () => {
    expect(html("2026-12-28T05:20:00Z")).toContain("Claude 5 小時桶剩");
    expect(html(null)).toContain("Claude 5 小時桶剩");
    const passed = html("2026-12-28T03:30:00Z");
    expect(passed).not.toContain("5 小時桶");
    expect(passed).toContain("42%");
  });
});
