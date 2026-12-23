"use client";

import Link from "next/link";

/**
 * 頁面讀取資料失敗時顯示(例如 Supabase 免費專案閒置暫停、網路錯誤)。
 * 不顯示錯誤原文(正式環境 Next 也不會傳給瀏覽器),只給白話說明與重試。
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4">
      <div role="alert" className="rounded-[10px] border border-stop/40 bg-card p-6">
        <h1 className="text-[1.3rem] font-bold">資料讀取失敗</h1>
        <p className="mt-2 text-sm text-muted">
          可能是資料庫暫停(Supabase 免費專案閒置約一週會暫停,需到後台按 Restore)或網路問題。畫面不會顯示猜測的數字。
        </p>
        {error.digest && <p className="num mt-2 text-xs text-muted">錯誤代碼 {error.digest}</p>}
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent hover:opacity-90"
          >
            重試
          </button>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted underline">
            回總覽
          </Link>
        </div>
      </div>
    </main>
  );
}
