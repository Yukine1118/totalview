import { FRESHNESS, TW_MARKET_HOLIDAYS, type FreshnessRule } from "@/config/freshness";
import { evaluateFreshness } from "@/lib/freshness";
import {
  calcPosition,
  fmtMoney,
  fmtPct,
  fmtPrice,
  fmtQty,
  fmtSigned,
  positionKey,
  signClass,
  strategyTotals,
  twdTotal,
} from "@/lib/portfolio";
import type { Account, Market, Portfolio, Position } from "@/lib/types";
import { DataTime, Section } from "@/components/DataTime";
import { EquityChart } from "@/components/charts";
import { StrategyTable } from "./StrategyTable";

const MARKET_LABEL: Record<Market, string> = { TW: "台股", CRYPTO: "加密貨幣" };

/** 真實部位用盤後規則;模擬部位跟著 bot 排程 */
export function ruleFor(account: Account, market: Market): FreshnessRule {
  return account === "real" ? FRESHNESS.realPositions[market] : FRESHNESS.paper;
}

function fresh(account: Account, market: Market, asOf: string | null, now: Date) {
  return evaluateFreshness(asOf, ruleFor(account, market), now, TW_MARKET_HOLIDAYS);
}

export function PortfolioView({ portfolio, now }: { portfolio: Portfolio; now: Date }) {
  const { account, positions, equity, summaries, fx, strategies } = portfolio;
  // 持股區、資產曲線區各自看自己的資料是不是 DEMO(兩者可能不一樣)
  const livePositions = account === "real" && !positions.isDemo;
  const liveEquity = account === "real" && !equity.isDemo;
  const markets = (["TW", "CRYPTO"] as const).filter((m) => positions.data.some((p) => p.market === m));
  const notConnected = livePositions ? (["TW", "CRYPTO"] as const).filter((m) => !markets.includes(m)) : [];

  return (
    <>
      <TotalsSection portfolio={portfolio} now={now} />

      <Section title="持股明細" isDemo={positions.isDemo}>
        {notConnected.length > 0 && (
          <ul className="mb-3 flex flex-col gap-2">
            {notConnected.map((m) => (
              <li key={m} className="rounded-[10px] border border-border bg-card px-4 py-3 text-sm text-muted" data-not-connected={m}>
                {MARKET_LABEL[m]}真實持股:尚未接入(還沒有任何 bot 匯入這個市場的真實持股)
              </li>
            ))}
          </ul>
        )}
        {livePositions && markets.length === 0 ? null : markets.length === 0 ? (
          <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted">無資料</p>
        ) : (
          <div className="flex flex-col gap-4">
            {markets.map((m) => (
              <PositionsGroup key={m} market={m} account={account} items={positions.data.filter((p) => p.market === m)} now={now} />
            ))}
          </div>
        )}
      </Section>

      <Section title="資產曲線" isDemo={equity.isDemo}>
        {equity.data.length === 0 ? (
          <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted" data-testid="equity-empty">
            {liveEquity ? NO_REAL_SNAPSHOT : "無資料"}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {equity.data.map((s) => {
              const last = s.points[s.points.length - 1];
              const first = s.points[0];
              const chg = first && last && first.equity ? ((last.equity - first.equity) / first.equity) * 100 : null;
              return (
                <article key={`${s.bot}-${s.currency}`} className="rounded-[10px] border border-border bg-card px-4 py-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-bold">
                      {MARKET_LABEL[s.market]} <span className="text-sm font-normal text-muted">· {s.currency} · {s.bot}</span>
                    </span>
                    <span className={`num text-sm ${signClass(chg)}`}>{fmtPct(chg)}</span>
                  </div>
                  <EquityChart points={s.points} currency={s.currency} label={`${MARKET_LABEL[s.market]}資產曲線`} />
                  <div className="mt-1">
                    <DataTime fresh={fresh(account, s.market, last?.at ?? null, now)} now={now} />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Section>

      {strategies && (
        <Section title="策略績效" isDemo={strategies.isDemo}>
          <StrategyTable items={strategies.data} now={now} />
        </Section>
      )}

      <Section title="bot 最新摘要" isDemo={summaries.isDemo}>
        {summaries.data.length === 0 ? (
          <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted">無資料</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {summaries.data.map((s) => (
              <li key={s.bot} className="rounded-[10px] border border-border bg-card px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-bold">{s.bot}</span>
                  <DataTime fresh={evaluateFreshness(s.asOf, FRESHNESS.botStatus.default, now)} now={now} />
                </div>
                <p className="mt-1 text-sm">{s.text}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {fx.data.length > 0 && (
        <p className="text-xs text-muted">
          匯率:
          {fx.data.map((r) => (
            <span key={`${r.base}${r.quote}`} className="ml-1">
              1 {r.base} = <span className="num">{r.rate}</span> {r.quote}(來源:{r.source}
              {fx.isDemo && r.source !== "DEMO" ? ",DEMO" : ""})
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** 總資產區用:真實頁、而且持股和快照都不是 DEMO,空的地方才寫「沒有資產快照」 */
function isLiveReal(portfolio: Portfolio): boolean {
  return portfolio.account === "real" && !portfolio.positions.isDemo && !portfolio.equity.isDemo;
}

const NO_REAL_SNAPSHOT = "真實帳戶沒有資產快照";

/** 總資產:依幣別分開,每個策略(bot)一列,策略之間不相加;有匯率才換算成台幣合計 */
function TotalsSection({ portfolio, now }: { portfolio: Portfolio; now: Date }) {
  const { account, positions, equity, fx } = portfolio;
  const live = isLiveReal(portfolio);
  const groups = strategyTotals(positions.data, equity.data);
  const twd = twdTotal(account, groups, fx.data);

  return (
    <Section title="總資產" isDemo={equity.isDemo || positions.isDemo}>
      {groups.length === 0 && (
        <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted" data-testid="totals-empty">
          {live ? `${NO_REAL_SNAPSHOT},也還沒有真實持股` : "無資料"}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {groups.map((g) => (
          <article key={g.currency} className="rounded-[10px] border border-border bg-card px-4 py-3.5" data-currency={g.currency}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-bold">{MARKET_LABEL[g.market]}</span>
              <span className="text-sm text-muted">{g.currency}</span>
            </div>
            <ul className="flex flex-col">
              {g.rows.map((r) => (
                <li key={r.bot} className="border-b border-border py-2 last:border-0 last:pb-0" data-strategy-total={r.bot}>
                  <div className="text-sm text-muted">{account === "paper" ? `策略 · ${r.bot}` : r.bot}</div>
                  <div className="num text-[1.5rem] font-semibold leading-tight">
                    {r.equity == null ? (
                      <span className="text-base font-normal text-muted">{live ? NO_REAL_SNAPSHOT : "無資料"}</span>
                    ) : (
                      fmtMoney(r.equity, r.currency)
                    )}
                  </div>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                    <dt className="text-muted">現金</dt>
                    <dd className="num text-right">{fmtMoney(r.cash, r.currency)}</dd>
                    <dt className="text-muted">持股市值</dt>
                    <dd className="num text-right">{r.holdings ? fmtMoney(r.holdings.marketValue, r.currency) : "—"}</dd>
                    <dt className="text-muted">未實現損益</dt>
                    <dd className={`num text-right ${signClass(r.holdings?.unrealized)}`}>
                      {r.holdings ? fmtSigned(r.holdings.unrealized, r.currency) : "—"}
                    </dd>
                  </dl>
                  {r.holdings && r.holdings.missingPrice > 0 && (
                    <p className="mt-1 text-xs text-warn">有 {r.holdings.missingPrice} 檔沒有現價,未計入市值與損益</p>
                  )}
                  <div className="mt-1">
                    <DataTime fresh={fresh(account, r.market, r.equityAt, now)} now={now} />
                  </div>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted" data-testid="twd-total">
        {twd.kind === "sum" ? (
          <>
            換算台幣合計 <span className="num font-semibold text-fg">{fmtMoney(twd.value, "TWD")}</span> TWD
            {fx.isDemo && "(DEMO 匯率)"}
          </>
        ) : twd.kind === "independent" ? (
          <>不換算合計:各策略資金獨立,不把策略相加</>
        ) : (
          <>
            不換算合計:{twd.kind === "missingFx" ? `缺少 ${twd.currencies.join("、")}→TWD 匯率` : "資料不足"}(不使用猜測的匯率)
          </>
        )}
      </p>
    </Section>
  );
}

function PositionsGroup({ market, account, items, now }: { market: Market; account: Account; items: Position[]; now: Date }) {
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-bold text-muted">{MARKET_LABEL[market]}</h3>

      {/* 手機:卡片 */}
      <ul className="flex flex-col gap-2 md:hidden">
        {items.map((p) => {
          const c = calcPosition(p);
          return (
            <li key={positionKey(p)} className="rounded-[10px] border border-border bg-card px-4 py-3" data-symbol={p.symbol} data-bot={p.bot}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold">
                  {p.symbol} <span className="text-sm font-normal text-muted">{p.name}</span>
                </span>
                <span className={`num ${signClass(c.unrealized)}`}>{fmtPct(c.unrealizedPct)}</span>
              </div>
              <div className="text-xs text-muted" data-testid="position-bot">
                {p.currency} · {p.bot}
              </div>
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-muted">數量</dt>
                <dd className="num text-right">{fmtQty(p.qty)}</dd>
                <dt className="text-muted">成本</dt>
                <dd className="num text-right">{fmtPrice(p.avgCost, p.currency)}</dd>
                <dt className="text-muted">現價</dt>
                <dd className="num text-right">{p.lastPrice == null ? "無資料" : fmtPrice(p.lastPrice, p.currency)}</dd>
                <dt className="text-muted">未實現損益</dt>
                <dd className={`num text-right ${signClass(c.unrealized)}`}>{fmtSigned(c.unrealized, p.currency)}</dd>
              </dl>
              <div className="mt-1">
                <DataTime fresh={fresh(account, market, p.priceAsOf, now)} now={now} prefix="報價時間" />
              </div>
            </li>
          );
        })}
      </ul>

      {/* 電腦:表格 */}
      <div className="hidden overflow-x-auto rounded-[10px] border border-border bg-card md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="px-3 py-2 font-medium">代號</th>
              <th className="px-3 py-2 text-right font-medium">數量</th>
              <th className="px-3 py-2 text-right font-medium">成本</th>
              <th className="px-3 py-2 text-right font-medium">現價</th>
              <th className="px-3 py-2 text-right font-medium">未實現損益</th>
              <th className="px-3 py-2 font-medium">報價時間</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => {
              const c = calcPosition(p);
              return (
                <tr key={positionKey(p)} className="border-b border-border last:border-0" data-symbol={p.symbol} data-bot={p.bot}>
                  <td className="px-3 py-2">
                    <span className="font-bold">{p.symbol}</span> <span className="text-muted">{p.name}</span>
                    <div className="text-xs text-muted">
                      {p.currency} · {p.bot}
                    </div>
                  </td>
                  <td className="num px-3 py-2 text-right">{fmtQty(p.qty)}</td>
                  <td className="num px-3 py-2 text-right">{fmtPrice(p.avgCost, p.currency)}</td>
                  <td className="num px-3 py-2 text-right">{p.lastPrice == null ? "無資料" : fmtPrice(p.lastPrice, p.currency)}</td>
                  <td className={`num px-3 py-2 text-right ${signClass(c.unrealized)}`}>
                    {fmtSigned(c.unrealized, p.currency)}
                    {c.unrealizedPct != null && <div className="text-xs">{fmtPct(c.unrealizedPct)}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <DataTime fresh={fresh(account, market, p.priceAsOf, now)} now={now} prefix="" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
