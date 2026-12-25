import type { AgentCard, StuckItem } from "@/lib/tasks/derive";

const STATE = {
  stuck: { label: "卡住", cls: "bg-stop font-bold text-card" },
  doing: { label: "在做", cls: "bg-soft font-medium text-accent" },
  todo: { label: "有待辦", cls: "border border-muted text-muted" },
  idle: { label: "空檔", cls: "border border-muted text-muted" },
} as const;

/** 各家 AI 手上的事 */
export function AgentCards({ agents }: { agents: AgentCard[] }) {
  if (!agents.length) return <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted">無資料</p>;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {agents.map((a) => (
        <article key={a.name} className="rounded-[10px] border border-border bg-card px-4 py-3.5" data-agent={a.name}>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="font-bold">{a.name}</h3>
            <span className={`whitespace-nowrap rounded-full px-2.5 text-sm leading-7 ${STATE[a.state].cls}`}>{STATE[a.state].label}</span>
          </div>
          {a.open.length ? (
            a.open.map((o, i) => (
              <p key={i} className="text-[0.95rem]">
                {o.status}:{o.name}
              </p>
            ))
          ) : (
            <p className="text-[0.95rem]">任務表上沒有待辦。</p>
          )}
          {a.lastDone && <small className="mt-1 block text-sm text-muted">上次完成:{a.lastDone}</small>}
        </article>
      ))}
    </div>
  );
}

/** 卡住或很久沒動 */
export function StuckList({ items }: { items: StuckItem[] }) {
  return (
    <ul className="rounded-[10px] border border-border bg-card px-4 py-1" data-testid="stuck-list">
      {items.length ? (
        items.map((s) => (
          <li key={s.id} className="border-t border-border py-3 first:border-t-0">
            <b>{s.name}</b>
            <small className="block text-sm text-muted">
              {s.why}
              {s.who && `,${s.who}`},編號 {s.id}
            </small>
          </li>
        ))
      ) : (
        <li className="py-3 text-sm text-muted">目前沒有。標「卡住」或 7 天沒更新的事會出現在這裡。</li>
      )}
    </ul>
  );
}
