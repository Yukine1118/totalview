import { FRESHNESS } from "@/config/freshness";
import { evaluateFreshness } from "@/lib/freshness";
import type { AiUsage } from "@/lib/types";
import { DataTime } from "@/components/DataTime";

/** 首頁的縮小版 AI 額度:一個服務一行;資料過期就寫「舊資料」,不顯示數字(避免誤信) */
export function UsageCompact({ items, now }: { items: AiUsage[]; now: Date }) {
  return (
    <ul className="rounded-[10px] border border-border bg-card px-4 py-1" data-testid="usage-compact">
      {items.map((u) => {
        const fresh = evaluateFreshness(u.asOf, FRESHNESS.aiUsage[u.source], now);
        const known = u.usedPct != null && fresh.state !== "none";
        const old = fresh.state === "stale";
        const value = !known ? "無資料" : old ? "舊資料" : `剩 ${Math.round((100 - u.usedPct!) * 10) / 10}%`;
        return (
          <li
            key={u.service}
            data-usage={u.service}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-border py-2.5 first:border-t-0"
          >
            <span className="font-medium">
              {u.service}
              <span className="ml-1.5 text-xs text-muted">{u.source === "auto" ? "自動" : "手動"}</span>
            </span>
            <span className={`num text-[0.95rem] ${!known || old ? "text-muted" : ""}`}>
              {value}
              {known && !old && u.usedPct5h != null && (
                <span className="ml-2 text-xs text-muted">5 小時桶剩 {Math.round((100 - u.usedPct5h) * 10) / 10}%</span>
              )}
            </span>
            <span className="w-full">
              <DataTime fresh={fresh} now={now} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
