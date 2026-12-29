import Link from "next/link";
import { redirect } from "next/navigation";
import { getAllowedSession } from "@/auth";
import { AppShell } from "@/components/AppShell";
import { DataTime, DemoBadge, Section } from "@/components/DataTime";
import { Fold } from "@/components/Fold";
import { CaseBoard } from "@/components/home/CaseBoard";
import { QuotaStrip } from "@/components/home/QuotaStrip";
import { WaitList } from "@/components/home/WaitList";
import { DoingList, QuietList, StuckBox } from "@/components/home/WorkLists";
import { FRESHNESS } from "@/config/freshness";
import { getOverview } from "@/lib/data/overview";
import { evaluateFreshness, formatTaipei } from "@/lib/freshness";
import { buildHome, prsToTasks, toTasks } from "@/lib/tasks/derive";

export const dynamic = "force-dynamic";

/** 「等你」放大的件數上限;超過的收進「還有 N 件」,首頁才能掃一眼就看完 */
const BIG = 3;

/**
 * 首頁:10 秒掃一眼就懂(版面由使用者三輪選出來,2026-12-27)。
 * 手機由上到下:AI 額度 → 等你 → 卡住 → AI 在做(先收起來)。
 * 電腦:額度橫排在上,左邊等你,右邊卡住 + AI 在做(直接攤開)。
 * 很久沒動、每個案子、還沒到日子的事收在最下面,點開才看。
 */
export default async function Home() {
  const session = await getAllowedSession();
  if (!session) redirect("/login");

  const now = new Date();
  const { aiUsage, bots, github, tasks } = await getOverview(now);
  const payload = tasks.data.payload;
  const prs = prsToTasks(github.data.openPrs);
  const home = payload ? buildHome(toTasks(payload, now), prs, payload, now) : buildHome([], prs, {}, now);
  const big = home.waitNow.slice(0, BIG);
  const rest = [...home.waitNow.slice(BIG), ...home.waitLater];
  const working = home.doing.filter((d) => !d.todo).length;
  const todo = home.doing.length - working;
  const quiet = home.stuck.filter((s) => s.kind === "quiet");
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

      <Section
        title="AI 額度還剩"
        isDemo={aiUsage.isDemo}
        right={
          <Link href="/import/usage" className="-my-2 inline-flex min-h-11 items-center text-sm text-accent underline">
            手動更新
          </Link>
        }
      >
        <QuotaStrip items={aiUsage.data} now={now} />
      </Section>

      <div className="grid grid-cols-1 items-start gap-[22px] md:grid-cols-[1.2fr_1fr] md:gap-4">
        <section aria-labelledby="wait-title" className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="wait-title" className="text-xl font-bold leading-snug text-balance">
              {!payload && !home.waitCount ? (
                "任務表還沒接上"
              ) : home.waitCount ? (
                <>
                  <span className="inline-block">
                    等你 {home.waitCount} 件{rest.length ? "," : ""}
                  </span>
                  {rest.length > 0 && <span className="inline-block">先做這 {big.length} 件</span>}
                </>
              ) : (
                "現在沒有事在等你"
              )}
            </h1>
            {tasks.isDemo && <DemoBadge />}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1">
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
          <div className="mt-2.5 flex flex-col gap-2.5">
            <WaitList items={big} now={now} testId="wait-now" />
            {rest.length > 0 && (
              <Fold title={`還有 ${rest.length} 件${home.waitNow.length > BIG ? "" : "不急"}`} desktopOpen testId="wait-more">
                <WaitList items={rest} now={now} later testId="wait-later" />
              </Fold>
            )}
          </div>
        </section>

        {payload && (
          <div className="flex min-w-0 flex-col gap-2.5 md:gap-4">
            <StuckBox items={home.stuck.filter((s) => s.kind === "stuck")} />
            <Fold
              desktopOpen
              testId="doing"
              title={
                <>
                  AI 在做 {working} 件
                  {todo > 0 && <small className="ml-2 text-sm font-normal text-muted">另有 {todo} 件還沒開始</small>}
                </>
              }
            >
              <DoingList items={home.doing} idle={home.idle} />
            </Fold>
          </div>
        )}
      </div>

      {payload && (
        <div className="flex flex-col gap-2.5">
          {quiet.length > 0 && (
            <Fold title={`很久沒動 ${quiet.length} 件`} testId="quiet">
              <QuietList items={quiet} />
            </Fold>
          )}
          <Fold title={`每個案子 ${home.cases.length} 個`} testId="cases">
            <div className="px-3 pb-3 pt-1">
              <CaseBoard cases={home.cases} />
              {home.noCase.length > 0 && (
                <p className="mt-2 text-sm text-muted">
                  有 {home.noCase.length} 列還沒填「案子」:編號 {home.noCase.join("、")}。
                </p>
              )}
            </div>
          </Fold>
          {home.soon.length > 0 && (
            <Fold title={`還沒到日子 ${home.soon.length} 件`} testId="soon">
              <ul className="px-4 py-1">
                {home.soon.map((t) => (
                  <li key={t.id} className="border-t border-border py-3 first:border-t-0">
                    {t.ask}
                    <small className="block text-sm text-muted">{[...t.cases, `編號 ${t.id}`].join(",")}</small>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </div>
      )}
    </AppShell>
  );
}
