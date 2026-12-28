import { importedAdapter } from "./manual";

/**
 * Claude Pro:沒有查詢訂閱額度的 API,但 Claude Code 每次回應會附帶額度(rate_limit_event,2026-12-28 實測)。
 * 雲端排程執行 scripts/claude-usage 讀出來送進 /api/ingest(說明 docs/claude-usage.md)。網站自己不呼叫。
 * /import/usage 仍可手動補;畫面用資料時間最新的那一筆。
 */
export const claudePro = importedAdapter("Claude Pro", "auto", "claude.ai → Settings → Usage(或 Claude Code 輸入 /usage)", "https://claude.ai/settings/usage");
