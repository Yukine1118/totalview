import type { Account, EquitySeries, FxRate, Market, Position } from "@/lib/types";

/** 單一持股的計算結果。現價缺漏時,市值與損益都是 null(不猜)。 */
export type PositionCalc = {
  cost: number;
  marketValue: number | null;
  unrealized: number | null;
  unrealizedPct: number | null;
};

export function calcPosition(p: Position): PositionCalc {
  const cost = p.qty * p.avgCost;
  if (p.lastPrice == null || !Number.isFinite(p.lastPrice)) {
    return { cost, marketValue: null, unrealized: null, unrealizedPct: null };
  }
  const marketValue = p.qty * p.lastPrice;
  const unrealized = marketValue - cost;
  return { cost, marketValue, unrealized, unrealizedPct: cost !== 0 ? (unrealized / cost) * 100 : null };
}

export type CurrencyTotal = {
  currency: string;
  cost: number;
  /** 有報價的部位市值合計 */
  marketValue: number;
  unrealized: number;
  /** 有幾檔沒有現價(沒算進市值與損益) */
  missingPrice: number;
};

/** 依幣別加總;不同幣別絕不直接相加 */
export function totalsByCurrency(positions: Position[]): CurrencyTotal[] {
  const map = new Map<string, CurrencyTotal>();
  for (const p of positions) {
    const t = map.get(p.currency) ?? { currency: p.currency, cost: 0, marketValue: 0, unrealized: 0, missingPrice: 0 };
    const c = calcPosition(p);
    if (c.marketValue == null) {
      t.missingPrice += 1;
    } else {
      t.cost += c.cost;
      t.marketValue += c.marketValue;
      t.unrealized += c.unrealized!;
    }
    map.set(p.currency, t);
  }
  return [...map.values()];
}

/** 持股清單的 React key:不同策略可能持有同一檔,所以用 bot + 代號 */
export function positionKey(p: Pick<Position, "bot" | "symbol">): string {
  return JSON.stringify([p.bot, p.symbol]);
}

/** 總資產區的一列:一個策略(= 資產曲線的 bot)在一個幣別下的數字 */
export type StrategyTotal = {
  bot: string;
  market: Market;
  currency: string;
  /** 這個策略最新的總資產(資產曲線最後一點);沒有快照 = null */
  equity: number | null;
  equityAt: string | null;
  cash: number | null;
  /** 只算這個策略自己的持股(bot 相同);沒有持股 = null */
  holdings: CurrencyTotal | null;
};

export type CurrencyGroup = { currency: string; market: Market; rows: StrategyTotal[] };

/**
 * 總資產:依幣別分組,每個策略一列。各策略起始資金獨立,所以策略之間不相加;
 * 每列的持股市值只算同一個 bot 的持股。
 * 順序:先照資產曲線出現的順序,再補「有持股、但沒有資產快照」的 bot。
 */
export function strategyTotals(positions: Position[], equity: EquitySeries[]): CurrencyGroup[] {
  const groups = new Map<string, CurrencyGroup>();
  const rowFor = (bot: string, currency: string, market: Market): StrategyTotal => {
    const g = groups.get(currency) ?? { currency, market, rows: [] };
    groups.set(currency, g);
    let row = g.rows.find((r) => r.bot === bot);
    if (!row) {
      row = { bot, market, currency, equity: null, equityAt: null, cash: null, holdings: null };
      g.rows.push(row);
    }
    return row;
  };
  for (const s of equity) {
    const last = s.points[s.points.length - 1] ?? null;
    const row = rowFor(s.bot, s.currency, s.market);
    row.equity = last?.equity ?? null;
    row.equityAt = last?.at ?? null;
    row.cash = s.cash ?? null;
  }
  for (const p of positions) rowFor(p.bot, p.currency, p.market);
  for (const g of groups.values()) {
    for (const row of g.rows) {
      row.holdings = totalsByCurrency(positions.filter((p) => p.bot === row.bot && p.currency === row.currency))[0] ?? null;
    }
  }
  return [...groups.values()];
}

export type TwdTotal =
  | { kind: "sum"; value: number }
  /** 模擬頁有兩列以上(多個策略,或同一策略有多個幣別):各自獨立,不合計 */
  | { kind: "independent" }
  | { kind: "missingFx"; currencies: string[] }
  | { kind: "insufficient" };

/**
 * 換算台幣合計。
 * - 真實頁:所有列(每個 bot × 幣別)的總資產都要有,且非台幣都要有匯率,才相加;缺一個就不算。
 * - 模擬頁:每一列(bot × 幣別)都當成獨立的資金池。只有一列時照上面算;
 *   兩列以上就不相加 —— 包括多個策略,也包括同一個策略同時有兩個幣別(例如 TWD 和 USDT)。
 *   (目前上傳腳本每個模擬 bot 只有一個幣別,所以實際上等於「兩個以上策略不相加」。)
 */
export function twdTotal(account: Account, groups: CurrencyGroup[], rates: FxRate[]): TwdTotal {
  const rows = groups.flatMap((g) => g.rows);
  if (account === "paper" && rows.length > 1) return { kind: "independent" };
  const missing = [...new Set(rows.filter((r) => r.currency !== "TWD" && !findRate(r.currency, "TWD", rates)).map((r) => r.currency))];
  if (missing.length) return { kind: "missingFx", currencies: missing };
  const converted = rows.map((r) => (r.equity == null ? null : convert(r.equity, r.currency, "TWD", rates)));
  if (rows.length === 0 || converted.some((v) => v == null)) return { kind: "insufficient" };
  return { kind: "sum", value: converted.reduce<number>((a, b) => a + (b ?? 0), 0) };
}

/**
 * 換算成目標幣別。只用「有提供」的匯率(base→quote 或反向);找不到就回 null,不猜。
 * 同幣別直接回傳。
 */
export function convert(amount: number, from: string, to: string, rates: FxRate[]): number | null {
  if (from === to) return amount;
  const direct = rates.find((r) => r.base === from && r.quote === to && r.rate > 0);
  if (direct) return amount * direct.rate;
  const inverse = rates.find((r) => r.base === to && r.quote === from && r.rate > 0);
  if (inverse) return amount / inverse.rate;
  return null;
}

export function findRate(from: string, to: string, rates: FxRate[]): FxRate | null {
  return (
    rates.find((r) => r.base === from && r.quote === to) ?? rates.find((r) => r.base === to && r.quote === from) ?? null
  );
}

/** 從曲線算最大回撤(%),給沒有回報 MDD 時參考用 */
export function maxDrawdownPct(values: number[]): number | null {
  if (values.length < 2) return null;
  let peak = values[0];
  let mdd = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    if (peak > 0) mdd = Math.min(mdd, ((v - peak) / peak) * 100);
  }
  return mdd;
}

// ───── 顯示格式 ─────

const DECIMALS: Record<string, number> = { TWD: 0 };

export function fmtMoney(n: number | null | undefined, currency: string): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const d = DECIMALS[currency] ?? 2;
  return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** 單價:台幣最多 2 位小數,其他幣別 2–6 位(不四捨五入成整數,避免看錯成本) */
export function fmtPrice(n: number | null | undefined, currency: string): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return currency === "TWD"
    ? n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function fmtQty(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

export function fmtPct(n: number | null | undefined, signed = true): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${signed && n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function fmtSigned(n: number | null | undefined, currency: string): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${fmtMoney(n, currency)}`;
}

/** 正負號顏色 class */
export function signClass(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n === 0) return "";
  return n > 0 ? "text-ok" : "text-stop";
}
