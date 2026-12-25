import Link from "next/link";
import { redirect } from "next/navigation";
import { getAllowedSession } from "@/auth";
import { AppShell } from "@/components/AppShell";
import { DataTime, DemoBadge, Section } from "@/components/DataTime";
import { AgentCards, StuckList } from "@/components/home/AgentCards";
import { CaseBoard } from "@/components/home/CaseBoard";
import { UsageCompact } from "@/components/home/UsageCompact";
import { WaitList } from "@/components/home/WaitList";
import { FRESHNESS } from "@/config/freshness";
import { getOverview } from "@/lib/data/overview";
import { evaluateFreshness, formatTaipei } from "@/lib/freshness";
import { buildHome, prsToTasks, toTasks } from "@/lib/tasks/derive";

export const dynamic = "force-dynamic";

/**
 * 首頁:最上面是「等你」的事,下面是每個案子的進度、各家 AI 手上的事、卡住或很久沒動的事。
 * 版面來自「作戰室首頁草圖」;舊首頁的 AI 額度縮小放到最下面,bot 閉環移到模擬部位頁,
 * 開放中的 PR 併進「等你」。
 */
export default async function Home() {
  const session = await getAllowedSession();
  if (!session) redirect("/login");

  const now = new Date();
  const { aiUsage, bots, github, tasks } = await getOverview(now);
  const payload = tasks.data.payload;
  const prs = prsToTasks(github.data.openPrs);
  const home = payload ? buildHome(toTasks(payload, now), prs, payload, now) : buildHome([], prs, {}, now);
  const stopped = bots.data.filter((b) => b.status === "stop");
  const anyDemo = tasks.isDemo || aiUsage.isDemo || github.isDemo;

  return (
    <AppShell login={session.user.login} active="/">
      {anyDemo && (
        <p role="note" className="rounded-[10px] border border-warn/60 bg-warn/10 px-4 py-2.5 text-sm text-warn">
          標示 <b>DEMO</b> 的區塊是虛構的範例資料,只用來看版面。接上真實資料後會自動換掉。
        </p>
      )}

      {stopped.length > 0 && (
        <p role="alert" className="rounded-[10px] border border-stop/60 bg-stop/10 px-4 py-2.5 text-sm text-stop">
          有 bot 停住了:{stopped.map((b) => b.bot).join("、")}。
          <Link href="/portfolio/paper#bots" className="ml-1 underline">
            看 bot 閉環
          </Link>
        </p>
      )}

      <section aria-labelledby="wait-title">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="wait-title" className="text-[clamp(1.9rem,6vw,2.75rem)] font-black leading-tight text-balance">
            {!payload && !home.waitCount ? (
              "任務表還沒接上"
            ) : home.waitCount ? (
              <>
                <span className="inline-block">
                  {home.waitCount} 件事在等你{home.waitLater.length ? "," : ""}
                </span>
                {home.waitLater.length > 0 && <span className="inline-block">先做這 {home.waitNow.length} 件</span>}
              </>
            ) : (
              "現在沒有事在等你"
            )}
          </h1>
          {tasks.isDemo && <DemoBadge />}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
          <DataTime fresh={evaluateFreshness(tasks.data.asOf, FRESHNESS.tasks, now)} now={now} prefix="任務表" />
          {github.data.asOf && (
            <span className="text-xs text-muted">PR 讀取於 {formatTaipei(new Date(github.data.asOf))}</span>
          )}
        </div>
        {!payload && !tasks.isDemo && (
          <p className="mt-2 text-sm text-muted">
            任務表同步還沒設定。設定方式見 repo 裡的 <code>docs/tasks-sync.md</code>。
          </p>
        )}
        {tasks.error && (
          <p role="alert" className="mt-2 rounded-md border border-warn/60 bg-warn/10 px-3 py-2 text-sm text-warn">
            {tasks.error}
          </p>
        )}
        {github.error && (
          <p role="alert" className="mt-2 rounded-md border border-warn/60 bg-warn/10 px-3 py-2 text-sm text-warn">
            PR 讀不到:{github.error}
          </p>
        )}
        <div className="mt-4 flex flex-col gap-2">
          <WaitList items={home.waitNow} testId="wait-now" />
          {home.waitLater.length > 0 && (
            <details open className="group/more">
              <summary className="flex min-h-11 cursor-pointer list-none items-center font-medium text-accent [&::-webkit-details-marker]:hidden">
                比較不急的 {home.waitLater.length} 件
              </summary>
              <WaitList items={home.waitLater} later testId="wait-later" />
            </details>
          )}
        </div>
      </section>

      {payload && (
        <>
          {home.soon.length > 0 && (
            <Section title="還沒到日子" isDemo={tasks.isDemo}>
              <ul className="rounded-[10px] border border-border bg-card px-4 py-1">
                {home.soon.map((t) => (
                  <li key={t.id} className="border-t border-border py-3 first:border-t-0">
                    <b>{t.ask}</b>
                    <small className="block text-sm text-muted">
                      {t.cases.join("、")}
                      {t.cases.length ? "," : ""}編號 {t.id}
                    </small>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="每個案子,球在誰手上" isDemo={tasks.isDemo}>
            <p className="text-sm text-muted">點案子看裡面每一件事。</p>
            <CaseBoard cases={home.cases} />
            {home.noCase.length > 0 && (
              <p className="mt-2 text-sm text-muted">
                有 {home.noCase.length} 列還沒填「案子」:編號 {home.noCase.join("、")}。
              </p>
            )}
          </Section>

          <Section title="各家 AI 手上的事" isDemo={tasks.isDemo}>
            <AgentCards agents={home.agents} />
          </Section>

          <Section title="卡住或很久沒動" isDemo={tasks.isDemo}>
            <StuckList items={home.stuck} />
          </Section>
        </>
      )}

      <Section
        title="AI 額度"
        isDemo={aiUsage.isDemo}
        right={
          <Link href="/import/usage" className="inline-flex min-h-11 items-center text-sm text-accent underline">
            手動更新
          </Link>
        }
      >
        <UsageCompact items={aiUsage.data} now={now} />
      </Section>
    </AppShell>
  );
}
