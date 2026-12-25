"use client";

import { useState } from "react";
import type { CaseRow } from "@/lib/tasks/derive";

const FILTERS = [
  ["all", "全部"],
  ["you", "等你"],
  ["ai", "AI 在做"],
  ["st", "卡住"],
  ["hold", "先放著"],
] as const;

type Filter = (typeof FILTERS)[number][0];

function Count({ n, kind }: { n: number; kind: "you" | "ai" | "st" }) {
  if (!n) return <span />;
  const cls = { you: "bg-warn font-bold text-on-warn", ai: "bg-soft font-medium text-accent", st: "bg-stop font-bold text-card" }[kind];
  return <span className={`justify-self-center whitespace-nowrap rounded-full px-2.5 text-sm leading-7 ${cls}`}>{n} 件</span>;
}

/** 每個案子,球在誰手上:可以篩選,點開看裡面每一件事 */
export function CaseBoard({ cases }: { cases: CaseRow[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  if (!cases.length) {
    return <p className="rounded-[10px] border border-border bg-card px-4 py-3.5 text-sm text-muted">無資料</p>;
  }
  const shown = cases.filter((c) => filter === "all" || c.keys.includes(filter));
  return (
    <>
      <div className="mb-3 mt-2 flex flex-wrap gap-2" role="group" aria-label="篩選案子">
        {FILTERS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
            className={`min-h-11 rounded-full border px-4 text-[0.95rem] ${
              filter === k ? "border-fg bg-fg text-bg" : "border-border bg-card text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-[10px] border border-border bg-card" data-testid="case-board">
        <div className="grid grid-cols-[1fr_repeat(3,62px)] items-center gap-x-1.5 border-b border-border px-3.5 py-2 text-sm text-muted">
          <span>案子</span>
          <b className="text-center font-medium">你</b>
          <b className="text-center font-medium">AI</b>
          <b className="text-center font-medium">卡住</b>
        </div>
        {shown.length === 0 && <p className="px-4 py-3 text-sm text-muted">沒有符合的案子。</p>}
        {shown.map((c) => (
          <details key={c.name} className="group border-t border-border first-of-type:border-t-0" data-case={c.name}>
            <summary className="grid min-h-11 cursor-pointer list-none grid-cols-[1fr_repeat(3,62px)] items-center gap-x-1.5 gap-y-0.5 px-3.5 py-3 [&::-webkit-details-marker]:hidden">
              <h3 className="font-bold">
                {c.name}
                <span className="font-normal text-muted text-sm group-open:hidden"> ＋</span>
                <span className="hidden font-normal text-muted text-sm group-open:inline"> －</span>
              </h3>
              {c.hold ? (
                <span className="col-span-3 justify-self-center rounded-full border border-dashed border-muted px-2.5 text-sm leading-7 text-muted">
                  先放著
                </span>
              ) : (
                <>
                  <Count n={c.you} kind="you" />
                  <Count n={c.ai} kind="ai" />
                  <Count n={c.stuck} kind="st" />
                </>
              )}
              <span className="col-span-full text-[0.95rem] text-muted">{c.line}</span>
            </summary>
            <ul className="px-3.5 pb-3.5 text-[0.95rem]">
              {c.items.map((it, i) => (
                <li key={i} className="border-t border-border py-2">
                  <b>{it.label}</b>
                  {"\u3000"}
                  {it.text}
                  <small className="block text-sm text-muted">{it.meta}</small>
                </li>
              ))}
              {c.more > 0 && (
                <li className="border-t border-border py-2 text-sm text-muted">另外 {c.more} 件在任務表上</li>
              )}
            </ul>
          </details>
        ))}
      </div>
    </>
  );
}
