import { manualAdapter } from "./manual";

/**
 * Gemini Pro(Google AI Pro / Gemini App):沒有公開 API(2026-11 查證)。
 * 2026-12-03 確認和 Antigravity CLI 的額度不是同一個池,不能用 `agy usage` 的數字。→ 手動。
 */
export const geminiPro = manualAdapter("Gemini Pro", "Gemini App 內的用量頁(和 Antigravity 不是同一個額度)");
