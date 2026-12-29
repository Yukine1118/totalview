import { FRESHNESS } from "@/config/freshness";
import { evaluateFreshness, formatAgo } from "@/lib/freshness";
import type { AiUsage } from "@/lib/types";

const round = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
/** 手機一格很窄,拿掉方案名稱(完整名稱在 /import/usage) */
const short = (s: string) => s.replace(/ (Pro|Premium)$/, "");

/** 5 小時的額度重置過後,之前讀到的數字就不對了 */
const resetPassed = (iso: string | null | undefined, now: Date) => !!iso && new Date(iso).getTime() <= now.getTime();

const AGO = { fresh: "text-muted", warn: "text-warn", stale: "text-stale", none: "text-muted" } as const;

/**
 * 首頁最上面的 AI 額度:一個服務一格,大字是「還剩」多少。
 * - 每格都寫多久以前的資料;過期就寫「舊資料」,不顯示數字(避免誤信)。
 * - 完全沒資料的服務收到下面一行,不佔格子。
 */
export function QuotaStrip({ items, now }: { items: AiUsage[]; now: Date }) {
  const rows = items.map((u) => ({ u, fresh: evaluateFreshness(u.asOf, FRESHNESS.aiUsage[u.source], now) }));
  const known = rows.filter((r) => r.u.usedPct != null && r.fresh.asOf);
  const none = rows.filter((r) => !known.includes(r));
  const buckets = known.filter((r) => r.u.usedPct5h != null && r.fresh.state !== "stale" && !resetPassed(r.u.resetAt5h, now));

  return (
    <div className="rounded-[10px] border border-border bg-card px-3.5 py-3" data-testid="quota">
      {known.length > 0 && (
        <ul className={`grid gap-x-3 gap-y-3 md:gap-x-7 ${known.length > 4 ? "grid-cols-3 md:grid-cols-5" : "grid-cols-4"}`}>
          {known.map(({ u, fresh }) => {
            const old = fresh.state === "stale";
            const used = round(u.usedPct!);
            const left = round(100 - used);
            const bar = used >= 90 ? "bg-stop" : used >= 70 ? "bg-warn" : "bg-accent";
            return (
              <li key={u.service} data-usage={u.service} data-fresh={fresh.state} className="min-w-0">
                <span className="block truncate text-[0.8rem] text-muted md:text-[0.95rem]" title={u.service}>
                  {short(u.service)}
                </span>
                {old ? (
                  <b className="block text-sm font-medium leading-7 text-muted md:text-lg md:leading-10">舊資料</b>
                ) : (
                  <b className="num block text-[1.1rem] font-semibold leading-7 md:text-[1.75rem] md:leading-10">
                    <span className="sr-only">還剩 </span>
                    {left}%
                  </b>
                )}
                <span className="block h-1.5 overflow-hidden rounded-full bg-track md:h-2" aria-hidden="true">
                  {!old && <i className={`block h-full rounded-full ${bar}`} style={{ width: `${left}%` }} />}
                </span>
                <small className={`mt-1 block text-xs ${AGO[fresh.state]}`}>{formatAgo(fresh.asOf!, now)}</small>
              </li>
            );
          })}
        </ul>
      )}
      {(buckets.length > 0 || none.length > 0) && (
        <p className={`flex flex-wrap gap-x-4 text-xs text-muted ${known.length ? "mt-2" : ""}`}>
          {buckets.map(({ u }) => (
            <span key={u.service}>
              {short(u.service)} 5 小時桶剩 <span className="num">{round(100 - u.usedPct5h!)}%</span>
            </span>
          ))}
          {none.length > 0 && <span>{none.map(({ u }) => u.service).join("、")}:無資料</span>}
        </p>
      )}
    </div>
  );
}
