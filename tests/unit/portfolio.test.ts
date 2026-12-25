import { describe, expect, it } from "vitest";
import {
  calcPosition,
  convert,
  fmtMoney,
  fmtPct,
  maxDrawdownPct,
  positionKey,
  strategyTotals,
  totalsByCurrency,
  twdTotal,
} from "@/lib/portfolio";
import type { EquitySeries, FxRate, Position } from "@/lib/types";

const base: Position = {
  bot: "t", account: "real", market: "TW", symbol: "X", qty: 1000, avgCost: 100,
  lastPrice: 110, currency: "TWD", priceAsOf: null, asOf: null,
};

describe("calcPosition", () => {
  it("算出市值與未實現損益", () => {
    expect(calcPosition(base)).toEqual({ cost: 100000, marketValue: 110000, unrealized: 10000, unrealizedPct: 10 });
  });
  it("沒有現價 → 市值與損益為 null(不猜)", () => {
    const c = calcPosition({ ...base, lastPrice: null });
    expect(c.marketValue).toBeNull();
    expect(c.unrealized).toBeNull();
  });
});

describe("totalsByCurrency", () => {
  it("不同幣別分開加總,沒現價的另外計數", () => {
    const t = totalsByCurrency([
      base,
      { ...base, symbol: "Y", lastPrice: 90 },
      { ...base, symbol: "Z", lastPrice: null },
      { ...base, market: "CRYPTO", symbol: "BTC", qty: 0.5, avgCost: 60000, lastPrice: 70000, currency: "USDT" },
    ]);
    const twd = t.find((x) => x.currency === "TWD")!;
    expect(twd.marketValue).toBe(200000);
    expect(twd.unrealized).toBe(0);
    expect(twd.missingPrice).toBe(1);
    expect(t.find((x) => x.currency === "USDT")!.unrealized).toBe(5000);
  });
});

describe("convert", () => {
  const rates: FxRate[] = [{ base: "USD", quote: "TWD", rate: 32, asOf: null, source: "t" }];
  it("有匯率才換算,也支援反向", () => {
    expect(convert(10, "USD", "TWD", rates)).toBe(320);
    expect(convert(320, "TWD", "USD", rates)).toBe(10);
    expect(convert(5, "TWD", "TWD", rates)).toBe(5);
  });
  it("沒有匯率 → null(USDT 不會被當成 USD)", () => {
    expect(convert(10, "USDT", "TWD", rates)).toBeNull();
  });
});

describe("maxDrawdownPct", () => {
  it("找出最大跌幅", () => {
    expect(maxDrawdownPct([100, 120, 90, 130])).toBeCloseTo(-25);
    expect(maxDrawdownPct([100])).toBeNull();
  });
});

describe("格式", () => {
  it("台幣不顯示小數,其他兩位", () => {
    expect(fmtMoney(1234567.8, "TWD")).toBe("1,234,568");
    expect(fmtMoney(1234.5, "USDT")).toBe("1,234.50");
    expect(fmtPct(3.456)).toBe("+3.46%");
    expect(fmtPct(null)).toBe("—");
  });
});

describe("fmtPrice", () => {
  it("台幣單價保留小數,不四捨五入成整數", async () => {
    const { fmtPrice } = await import("@/lib/portfolio");
    expect(fmtPrice(180.5, "TWD")).toBe("180.5");
    expect(fmtPrice(985, "TWD")).toBe("985");
    expect(fmtPrice(0.000123, "USDT")).toBe("0.000123");
  });
});

describe("strategyTotals / twdTotal(虛構資料)", () => {
  const at = "2026-12-02T06:00:00.000Z";
  const series = (bot: string, currency: string, equity: number, cash: number | null): EquitySeries => ({
    bot,
    account: "paper",
    market: currency === "TWD" ? "TW" : "CRYPTO",
    currency,
    cash,
    points: [
      { at: "2026-12-01T06:00:00.000Z", equity: 1 },
      { at, equity },
    ],
  });
  const p = (bot: string, symbol: string, currency = "TWD", lastPrice: number | null = 110): Position => ({
    ...base,
    bot,
    symbol,
    currency,
    lastPrice,
  });

  it("每個 bot 一列,取最後一點與自己的持股;沒有曲線的 bot 補一列", () => {
    const groups = strategyTotals(
      [p("甲", "A"), p("乙", "A"), p("乙", "B", "TWD", null), p("丙", "C")],
      [series("甲", "TWD", 500_000, 390_000), series("乙", "TWD", 200_000, 90_000)],
    );
    expect(groups).toHaveLength(1);
    const [a, b, c] = groups[0].rows;
    expect([a.bot, a.equity, a.cash, a.equityAt, a.holdings?.marketValue]).toEqual(["甲", 500_000, 390_000, at, 110_000]);
    expect([b.bot, b.equity, b.holdings?.marketValue, b.holdings?.missingPrice]).toEqual(["乙", 200_000, 110_000, 1]);
    expect([c.bot, c.equity, c.cash, c.holdings?.marketValue]).toEqual(["丙", null, null, 110_000]);
  });

  it("不同幣別分組,不相加", () => {
    const groups = strategyTotals([p("甲", "X", "USDT", 2)], [series("甲", "TWD", 1000, 0), series("甲", "USDT", 50, 48)]);
    expect(groups.map((g) => [g.currency, g.rows.length])).toEqual([
      ["TWD", 1],
      ["USDT", 1],
    ]);
    expect(groups[1].rows[0].holdings?.marketValue).toBe(2000);
    expect(groups[0].rows[0].holdings).toBeNull();
  });

  const fx: FxRate[] = [{ base: "USDT", quote: "TWD", rate: 30, asOf: at, source: "test" }];

  it("真實頁:每一列都有總資產與匯率才相加", () => {
    const real = (s: EquitySeries): EquitySeries => ({ ...s, account: "real" });
    const groups = strategyTotals([], [real(series("甲", "TWD", 1000, 0)), real(series("乙", "USDT", 10, 0))]);
    expect(twdTotal("real", groups, fx)).toEqual({ kind: "sum", value: 1300 });
    expect(twdTotal("real", groups, [])).toEqual({ kind: "missingFx", currencies: ["USDT"] });
    expect(twdTotal("real", strategyTotals([p("丙", "A")], [series("甲", "TWD", 1000, 0)]), fx)).toEqual({ kind: "insufficient" });
    expect(twdTotal("real", [], fx)).toEqual({ kind: "insufficient" });
  });

  it("模擬頁:多個策略不合計;只有一個策略時照常換算", () => {
    const two = strategyTotals([], [series("甲", "TWD", 1000, 0), series("乙", "TWD", 2000, 0)]);
    expect(twdTotal("paper", two, fx)).toEqual({ kind: "independent" });
    expect(twdTotal("paper", strategyTotals([], [series("甲", "USDT", 10, 0)]), fx)).toEqual({ kind: "sum", value: 300 });
  });

  it("模擬頁:同一個策略有兩個幣別時也當成兩個資金池,不合計(審查 R5)", () => {
    const oneBotTwoCurrencies = strategyTotals([], [series("甲", "TWD", 1000, 0), series("甲", "USDT", 10, 0)]);
    expect(twdTotal("paper", oneBotTwoCurrencies, fx)).toEqual({ kind: "independent" });
  });

  it("positionKey 分得出不同策略的同一檔", () => {
    expect(positionKey(p("甲", "A"))).not.toBe(positionKey(p("乙", "A")));
    expect(positionKey({ bot: "a|b", symbol: "c" })).not.toBe(positionKey({ bot: "a", symbol: "b|c" }));
  });
});
