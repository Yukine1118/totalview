import Link from "next/link";
import { redirect } from "next/navigation";
import { getAllowedSession } from "@/auth";
import { AppShell } from "@/components/AppShell";
import { Section } from "@/components/DataTime";
import { UsageCards } from "@/components/overview/UsageCards";
import { getAiUsage } from "@/lib/data/overview";
import { fetchCurrentItems, isDbConfigured } from "@/lib/db";
import { readAllUsage, USAGE_ADAPTERS } from "@/lib/usage";
import { isoToTaipeiLocal } from "@/lib/usage/manualReport";
import { UsageForm, type UsageRow } from "./UsageForm";

export const dynamic = "force-dynamic";

export default async function ManualUsagePage() {
  const session = await getAllowedSession();
  if (!session) redirect("/login");

  const now = new Date();
  const dbReady = isDbConfigured();
  const [current, usage] = await Promise.all([readAllUsage(dbReady ? await fetchCurrentItems() : [], now), getAiUsage(now)]);
  const initial: UsageRow[] = USAGE_ADAPTERS.map((a, i) => ({
    service: a.service,
    whereToCheck: a.whereToCheck,
    checkUrl: a.checkUrl,
    usedPct: current[i].usedPct == null ? "" : String(current[i].usedPct),
    resetLocal: isoToTaipeiLocal(current[i].resetAt),
    note: current[i].note ?? "",
    currentAsOf: current[i].asOf,
  }));

  return (
    <AppShell login={session.user.login} active="/import">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-[1.6rem] font-bold">手動更新 AI 用量</h1>
        <Link href="/" className="text-sm text-muted underline">
          回總覽
        </Link>
      </div>
      <p className="text-sm text-muted">
        Gemini Pro、Google AI Studio 沒有官方 API,請到各服務的用量頁看完後填在這裡。
        Claude Pro 由雲端排程自動回報。
        Antigravity 用本機指令 agy usage 自動上傳(和 Gemini App 的額度不同);Grok Premium 的完整額度仍要手動,只有 Bot 用掉的部分可以自動上傳。
        這張表單也是 Claude、Antigravity 和 Grok 的備援。儲存時會走和「匯入」一樣的檢查,並留下歷史版本。
      </p>
      <Section title="目前的額度" isDemo={usage.isDemo}>
        <UsageCards items={usage.data} now={now} />
      </Section>
      <Section title="更新數字">
        <UsageForm initial={initial} dbReady={dbReady} />
      </Section>
    </AppShell>
  );
}
