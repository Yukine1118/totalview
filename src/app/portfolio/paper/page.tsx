import { redirect } from "next/navigation";
import { getAllowedSession } from "@/auth";
import { AppShell } from "@/components/AppShell";
import { PortfolioView } from "@/components/portfolio/PortfolioView";
import { Section } from "@/components/DataTime";
import { BotFlow } from "@/components/overview/BotFlow";
import { getBotStatuses } from "@/lib/data/overview";
import { getPortfolio } from "@/lib/data/portfolio";

export const dynamic = "force-dynamic";

export default async function PaperPortfolioPage() {
  const session = await getAllowedSession();
  if (!session) redirect("/login");

  const now = new Date();
  const [portfolio, bots] = await Promise.all([getPortfolio("paper", now), getBotStatuses(now)]);
  const isDemo = portfolio.positions.isDemo || portfolio.equity.isDemo;

  return (
    <AppShell login={session.user.login} active="/portfolio/paper" variant="paper">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-[1.6rem] font-bold text-paper">模擬部位</h1>
        <span className="rounded-full border border-paper px-2 text-[0.72rem] font-bold leading-5 text-paper">PAPER 模擬</span>
      </div>
      {isDemo && (
        <p className="rounded-[10px] border border-warn/60 bg-warn/10 px-4 py-2.5 text-sm text-warn">
          目前顯示的是 <b>DEMO</b> 範例資料(虛構數字)。匯入 bot 的模擬帳本後會自動換掉。
        </p>
      )}
      <PortfolioView portfolio={portfolio} now={now} />
      <div id="bots" className="scroll-mt-28">
        <Section title="bot 閉環" isDemo={bots.isDemo}>
          <BotFlow bots={bots.data} now={now} />
        </Section>
      </div>
    </AppShell>
  );
}
