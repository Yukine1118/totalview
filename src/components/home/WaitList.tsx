import { askText, safeUrl, type Task } from "@/lib/tasks/derive";

/** 「等你」清單:點開看任務原文、一句回報、結果連結 */
export function WaitList({ items, later = false, testId }: { items: Task[]; later?: boolean; testId?: string }) {
  if (!items.length) return null;
  return (
    <ul
      data-testid={testId}
      className={`overflow-hidden rounded-[10px] border ${later ? "border-border bg-card" : "border-warn bg-you-bg"}`}
    >
      {items.map((t) => {
        const url = safeUrl(t.url);
        return (
          <li key={`${t.fromPr ? "pr" : "t"}-${t.id}`} className={`border-t first:border-t-0 ${later ? "border-border" : "border-you-line"}`}>
            <details className="group">
              <summary className="grid min-h-11 cursor-pointer list-none grid-cols-[1fr_auto] gap-x-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                <span className="text-sm text-muted">{t.cases.join("、") || "還沒分類"}</span>
                <span className={`col-start-1 leading-snug ${later ? "font-medium" : "text-[1.05rem] font-bold"}`}>{askText(t)}</span>
                <span className="col-start-2 row-span-2 row-start-1 self-center text-muted" aria-hidden="true">
                  <span className="group-open:hidden">＋</span>
                  <span className="hidden group-open:inline">－</span>
                </span>
              </summary>
              <div className="px-4 pb-4 text-[0.95rem]">
                <p className="mb-2 max-w-[42em]">
                  <b>{t.fromPr ? "PR" : `編號 ${t.id}`}:</b>
                  {t.task}
                </p>
                {t.report && <p className="mb-2 max-w-[42em] text-muted">{t.report}</p>}
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-medium text-on-accent"
                  >
                    {t.fromPr ? "打開 PR" : "打開結果"}
                  </a>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
