import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PortfolioView } from "@/components/portfolio/PortfolioView";
import type { EquitySeries, Portfolio, Position } from "@/lib/types";

/** 全部是虛構資料(代號、策略名、金額都是編的) */
const NOW = new Date("2026-12-02T08:00:00Z");
const AT = "2026-12-02T06:00:00.000Z";

function pos(bot: string, symbol: string, extra: Partial<Position> = {}): Position {
  return {
    bot, account: "paper", market: "TW", symbol, name: `虛構${symbol}`, qty: 10, avgCost: 100,
    lastPrice: 110, currency: "TWD", priceAsOf: AT, asOf: AT, ...extra,
  };
}

function curve(bot: string, equity: number, cash: number | null, extra: Partial<EquitySeries> = {}): EquitySeries {
  return { bot, account: "paper", market: "TW", currency: "TWD", cash, points: [{ at: AT, equity }], ...extra };
}

function portfolio(p: Partial<Portfolio> & Pick<Portfolio, "account">, isDemo = false): Portfolio {
  const s = <T,>(data: T) => ({ isDemo, data });
  return { positions: s([]), equity: s([]), summaries: s([]), fx: s([]), ...p };
}

const render = (p: Portfolio) => renderToStaticMarkup(createElement(PortfolioView, { portfolio: p, now: NOW }));

/** 取出某個屬性值開頭的元素到下一個同類元素之前的 HTML(夠用來檢查每列的內容) */
function block(html: string, attr: string, value: string): string {
  const start = html.indexOf(`${attr}="${value}"`);
  expect(start, `${attr}=${value}`).toBeGreaterThanOrEqual(0);
  const next = html.indexOf(`${attr}="`, start + 1);
  return html.slice(start, next === -1 ? undefined : next);
}

describe("PortfolioView 總資產(第 2 項)", () => {
  const paper = portfolio({
    account: "paper",
    positions: { isDemo: false, data: [pos("策略甲", "9001"), pos("策略乙", "9001", { qty: 20 }), pos("策略乙", "9002", { lastPrice: 50, avgCost: 40 })] },
    equity: { isDemo: false, data: [curve("策略甲", 100_000, 98_900), curve("策略乙", 50_000, 46_800)] },
  });

  it("每個策略一列,總資產、現金、持股市值都是該策略自己的", () => {
    const html = render(paper);
    const a = block(html, "data-strategy-total", "策略甲");
    expect(a).toContain("100,000");
    expect(a).toContain("98,900");
    expect(a).toContain("1,100"); // 10 × 110
    const b = block(html, "data-strategy-total", "策略乙");
    expect(b).toContain("50,000");
    expect(b).toContain("46,800");
    expect(b).toContain("2,700"); // 20 × 110 + 10 × 50
    // 不把策略相加
    expect(html).not.toContain("150,000");
    expect(html).not.toContain("3,800");
  });

  it("模擬頁多個策略不換算合計", () => {
    expect(block(render(paper), "data-testid", "twd-total")).toContain("各策略資金獨立");
  });
});

describe("PortfolioView 持股清單(第 3 項)", () => {
  const paper = portfolio({
    account: "paper",
    positions: { isDemo: false, data: [pos("策略甲", "9001"), pos("策略乙", "9001")] },
  });

  it("手機卡片寫出策略名稱;同一檔被兩個策略持有時兩列都在", () => {
    const html = render(paper);
    const cards = html.match(/<li[^>]*data-symbol="9001"[^>]*>/g) ?? [];
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => /data-bot="([^"]+)"/.exec(c)?.[1])).toEqual(["策略甲", "策略乙"]);
    expect(html.match(/data-testid="position-bot">TWD · 策略甲</g)).toHaveLength(1);
    expect(html.match(/data-testid="position-bot">TWD · 策略乙</g)).toHaveLength(1);
    expect(html.match(/<tr[^>]*data-symbol="9001"/g)).toHaveLength(2);
  });
});

describe("PortfolioView 真實頁空白說明(第 4 項)", () => {
  it("真實頁、非 DEMO、什麼都沒有:兩個市場都寫尚未接入,總資產和曲線寫沒有資產快照", () => {
    const html = render(portfolio({ account: "real" }));
    expect(block(html, "data-not-connected", "TW")).toContain("台股真實持股:尚未接入");
    expect(block(html, "data-not-connected", "CRYPTO")).toContain("加密貨幣真實持股:尚未接入");
    expect(block(html, "data-testid", "totals-empty")).toContain("真實帳戶沒有資產快照");
    expect(block(html, "data-testid", "equity-empty")).toContain("真實帳戶沒有資產快照");
  });

  it("真實頁只有台股持股、沒有快照:加密貨幣尚未接入,台股總資產寫沒有資產快照", () => {
    const html = render(
      portfolio({ account: "real", positions: { isDemo: false, data: [pos("真實虛構", "9001", { account: "real" })] } }),
    );
    expect(html).not.toContain('data-not-connected="TW"');
    expect(block(html, "data-not-connected", "CRYPTO")).toContain("尚未接入");
    expect(block(html, "data-strategy-total", "真實虛構")).toContain("真實帳戶沒有資產快照");
    expect(block(html, "data-strategy-total", "真實虛構")).toContain("1,100");
  });

  it("DEMO 真實頁不寫尚未接入", () => {
    const html = render(portfolio({ account: "real" }, true));
    expect(html).not.toContain("尚未接入");
    expect(html).not.toContain("真實帳戶沒有資產快照");
    expect(html).toContain("無資料");
  });

  it("模擬頁維持原本的無資料", () => {
    const html = render(portfolio({ account: "paper" }));
    expect(html).not.toContain("尚未接入");
    expect(html).not.toContain("真實帳戶沒有資產快照");
    expect(block(html, "data-testid", "equity-empty")).toContain("無資料");
  });
});
