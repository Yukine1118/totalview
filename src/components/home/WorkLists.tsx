import type { DoingItem, StuckItem } from "@/lib/tasks/derive";

const meta = (s: StuckItem) => [s.why, s.who, `編號 ${s.id}`].filter(Boolean).join(",");

/** 卡住的事自己一塊(紅框);沒有就一行帶過 */
export function StuckBox({ items }: { items: StuckItem[] }) {
  if (!items.length) {
    return (
      <p className="rounded-[10px] border border-border bg-card px-4 py-3 text-sm text-muted" data-testid="stuck-list">
        沒有卡住的事。
      </p>
    );
  }
  return (
    <section data-testid="stuck-list" className="rounded-[10px] border border-stop bg-card px-4 py-3">
      <h2 className="font-bold text-stop">卡住 {items.length} 件</h2>
      <ul>
        {items.map((s) => (
          <li key={s.id} className="mt-1.5">
            {s.name}
            <small className="line-clamp-2 text-sm text-muted">{meta(s)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 很久沒動(7 天以上沒更新) */
export function QuietList({ items }: { items: StuckItem[] }) {
  return (
    <ul className="px-4 py-1">
      {items.map((s) => (
        <li key={s.id} className="border-t border-border py-3 first:border-t-0">
          {s.name}
          <small className="block text-sm text-muted">{meta(s)}</small>
        </li>
      ))}
    </ul>
  );
}

const MAX = 8;

/** AI 在做的事:每件寫做到哪(任務表的「一句回報」)。沒回報就寫「無資料」,不猜進度 */
export function DoingList({ items, idle }: { items: DoingItem[]; idle: string[] }) {
  return (
    <>
      <ul>
        {items.length === 0 && <li className="px-4 py-3 text-sm text-muted">任務表上沒有 AI 在做的事。</li>}
        {items.slice(0, MAX).map((d) => (
          <li key={d.id} className="border-t border-border px-4 py-2.5 first:border-t-0">
            <p className="flex items-baseline justify-between gap-3">
              <span>{d.name}</span>
              <small className="shrink-0 text-sm text-muted">{d.who}</small>
            </p>
            <small className="line-clamp-2 text-sm text-muted">
              {d.todo ? "還沒開始" : `做到哪:${d.progress ?? "無資料"}`}
              {d.when && `(${d.when})`}
            </small>
          </li>
        ))}
      </ul>
      {(items.length > MAX || idle.length > 0) && (
        <p className="border-t border-border px-4 py-2.5 text-sm text-muted">
          {items.length > MAX && `另外 ${items.length - MAX} 件在任務表上。`}
          {idle.length > 0 && `手上沒事:${idle.join("、")}`}
        </p>
      )}
    </>
  );
}
