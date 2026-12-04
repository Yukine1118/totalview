import { importedAdapter } from "./manual";

/**
 * Antigravity:官方 CLI `agy usage --json`(2026-12-03 實測)。
 * 和 Gemini App 的額度池不同,所以不能拿來填 Gemini Pro。
 * 網站不呼叫 CLI。本機收集後經上傳腳本寫入;沒有資料就顯示「自動、無資料」,不猜。
 * /import/usage 仍可手動補週額度。手動儲存不會帶 5 小時桶(避免把舊數字標成剛剛看到的)。
 */
export const antigravity = importedAdapter("Antigravity", "auto", "本機 agy usage(自動上傳)。手動儲存只更新週額度");
