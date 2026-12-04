import { manualAdapter } from "./manual";

/**
 * Grok Premium / SuperGrok:完整額度沒有公開 API(2026-11 查證,2026-12 仍是如此)。
 * 第三方擴充是自己估算,不可靠 → 這張卡預設手動。
 * Bot 用掉的部分可由本機收集後匯入,source 設 "auto",note 註明只含 Bot、不含完整 Premium。
 */
export const grokPremium = manualAdapter(
  "Grok Premium",
  "完整額度:grok.com 或 App → Settings → Usage。Bot 部分可自動上傳,備註請寫明只含 Bot",
  "https://grok.com",
);
