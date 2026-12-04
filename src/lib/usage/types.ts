import type { AiUsage } from "@/lib/types";

export const AI_SERVICES = ["Claude Pro", "Gemini Pro", "Antigravity", "Grok Premium", "Google AI Studio"] as const;
export type AiService = (typeof AI_SERVICES)[number];

/** 從資料庫讀到的匯入資料(adapter 需要時可以用) */
export type UsageItem = { bot: string; kind: string; key: string; as_of: string; payload: unknown };

/**
 * 每個 AI 服務一個 adapter。
 * - mode "manual":讀最新一筆匯入。沒有資料時卡片標「手動」。
 * - mode "auto":同樣只讀匯入(網站不自己打外部 API)。沒有資料時卡片標「自動」。
 *   Antigravity 是 auto。Grok 的 Bot 部分是匯入時把 source 設成 "auto",adapter 仍是 manual。
 * 規則:拿不到就回傳 usedPct = null(畫面顯示「無資料」),不可以猜。
 */
export type UsageAdapter = {
  service: AiService;
  mode: "manual" | "auto";
  /** 給使用者看的:去哪裡看用量 */
  whereToCheck: string;
  checkUrl?: string;
  read(ctx: { items: UsageItem[]; now: Date }): Promise<AiUsage>;
};
