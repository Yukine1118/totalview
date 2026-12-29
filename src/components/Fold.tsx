"use client";

import { useEffect, useId, useState } from "react";

/**
 * 可以收合的卡片。手機一律先收起來;desktopOpen = 電腦(≥768px)先攤開。
 * 第一次畫面用 CSS 決定開或關,所以載入時不會閃一下。
 */
export function Fold({
  title,
  desktopOpen = false,
  testId,
  children,
}: {
  title: React.ReactNode;
  desktopOpen?: boolean;
  testId?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState<boolean | null>(null);
  const id = useId();

  useEffect(() => {
    setOpen(desktopOpen && window.matchMedia("(min-width: 768px)").matches);
  }, [desktopOpen]);

  const first = desktopOpen ? "hidden md:block" : "hidden";
  return (
    <div className="overflow-hidden rounded-[10px] border border-border bg-card" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open ?? undefined}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-2 text-left font-bold"
      >
        <span>{title}</span>
        <span className="shrink-0 text-sm font-normal text-accent" aria-hidden="true">
          {open === null ? (
            <>
              <span className={desktopOpen ? "md:hidden" : undefined}>展開</span>
              {desktopOpen && <span className="hidden md:inline">收起</span>}
            </>
          ) : open ? (
            "收起"
          ) : (
            "展開"
          )}
        </span>
      </button>
      <div id={id} className={`border-t border-border ${open === null ? first : open ? "" : "hidden"}`}>
        {children}
      </div>
    </div>
  );
}
