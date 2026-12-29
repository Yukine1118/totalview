# AI 用量自動化可行性(2026-11 初查,2026-12-28 更新)

原則:只用官方 API 或可靠來源;不爬網頁、不用登入 cookie、不違反服務條款。拿不到就手動,畫面顯示「手動」標籤與資料時間。讀不到的數字留空,不猜。

| 服務 | 有官方來源可查訂閱額度? | 結論 | 去哪裡看 |
|---|---|---|---|
| Claude Pro | 沒有查詢 API,但 Claude Code 的回應會附帶額度百分比(`rate_limit_event`,2026-12-28 實測;沒有正式文件) | **自動**(雲端排程,見 `docs/claude-usage.md`) | claude.ai → Settings → Usage;Claude Code 輸入 `/usage` |
| Gemini Pro(Google AI Pro / Gemini App) | 沒有公開 API | **手動** | Gemini App 內 |
| Antigravity | 有。官方 CLI `agy usage --json`(2026-12-03 實測) | **自動** | 本機 CLI。和 Gemini App **不是同一個額度池**,不能拿來填 Gemini Pro |
| Grok Premium / SuperGrok | 完整額度沒有。xAI 官方 FAQ 只說明 Settings → Usage;第三方擴充是自行估算 | **手動**。Bot 用掉的部分可自動上傳 | grok.com / App → Settings → Usage |
| Google AI Studio / Gemini API | 也許:Cloud Monitoring 有 `generativelanguage.googleapis.com` 的配額指標 | **暫時手動**(見下方) | aistudio.google.com |

自動上傳大約一天 1–2 次,所以 `ai_usage` 的自動過期門檻是 **26 小時**(手動仍是 24 小時)。見 `src/config/freshness.ts`。

## Antigravity(2026-12-03)

`agy usage --json` 回傳兩個群組。卡片只用 **Gemini Models**:

- `gemini-weekly`(週)→ `used_pct` / `reset_at`,是卡片上的主數字、進度條、重置時間。
- `gemini-5h`(5 小時)→ 選填欄位 `used_pct_5h` / `reset_at_5h`,卡片第二行。舊的匯入沒有這兩欄,仍然合法。

已用 % = `(1 - remaining_fraction) × 100`,夾在 0–100,四捨五入到整數。`reset_time` 若是 1970 或 unix epoch,代表這個桶還沒用過,不寫成重置時間。完全沒用過的桶,agy 可能直接省略 `reset_time`(2026-12-28 查明),一樣處理。

另一群 **Claude and GPT models**(`3p-weekly`、`3p-5h`)不另開卡片。只有真的有用掉才寫進 `note`。

轉換是純函式 `scripts/aiwr-upload/lib/agyUsage.ts`(`parseAgyUsage`)。缺欄位或群組/bucket 變了就回錯誤,不猜。網站(Vercel)不執行 CLI。本機收集程式不在這個 repo;它把結果寫成 JSON,上傳腳本的 `ai_usage` 來源再送進 `/api/ingest`。檔案缺失或無效只警告,不擋持股上傳。

## Grok Premium 的 Bot 部分(2026-12-03)

完整 Premium(含 App 對話)仍然沒有公開 API,第三方擴充是本機估算,不做。

Bot 用掉的那一段可以由本機收集(收集程式不在這個 repo),匯入時:

- `service` 仍是 `"Grok Premium"`(沒有新的服務名稱,也沒有改 schema 的必填欄位)。
- `source` 設 `"auto"`(這個值本來就允許)。
- `note` 寫明只含 Bot、不含完整 Premium,例如 `只含 Grok Bot,不含完整 Premium`。

畫面上的「自動 / 手動」標籤跟這筆的 `source`。用 `/import/usage` 手填的完整額度仍是 `manual`。

## 為什麼不做的方案

- **Claude Code 本機紀錄(`~/.claude/projects/*.jsonl`)**:裡面只有 token 數,沒有 Pro 方案的額度上限,無法換算成「已用 %」。硬算就是編造數字 → 不做。
- **用程式操作 `/usage` 畫面或瀏覽器擷取**:社群有人用 `expect` 讀 Claude Code 的 `/usage` 輸出,但這是擷取畫面、介面一改就壞,也需要在你電腦常駐 → 不做。
- **瀏覽器擴充功能讀 Grok 用量**:作者自己說明是本機估算、不準確 → 不做。
- **用 Antigravity 的數字填 Gemini Pro**:2026-12-03 實測兩者不是同一個額度池 → 不做。

## Google AI Studio 自動化(待決定)

可行路線:Google Cloud Monitoring API(`timeSeries.list`)讀 `generativelanguage.googleapis.com` 的 quota usage / limit 指標。
需要:
1. Gemini API key 所屬的 Google Cloud 專案 ID。
2. 一個只有 `roles/monitoring.viewer`(唯讀)的服務帳號金鑰,放在 Vercel 環境變數。
風險:有開發者回報免費方案的用量不一定出現在 Quota 頁 / Monitoring;要先實測確認讀得到數字,才改成自動。
實作方式:把 `src/lib/usage/adapters/googleAiStudio.ts` 換成 `mode: "auto"` 的 adapter,讀不到時回傳 `usedPct: null`。

## 參考來源
- Anthropic Claude Code issue:沒有程式化查詢訂閱用量的方法 — https://github.com/anthropics/claude-code/issues/44328
- 查看 Claude 用量的方法(claude.ai/settings/usage、/usage)— https://dev.to/raxxostudios/how-to-check-your-claude-usage-limit-3-ways-62o
- xAI Grok FAQ(Settings → Usage)— https://docs.x.ai/grok/faq
- Grok 用量擴充功能說明「本機估算、可能不準」— https://chromewebstore.google.com/detail/grok-rate-limit-display/fcoijmefliggikpeofhojmkpoooocifk
- Gemini API 在 Cloud Monitoring 的配額指標(Datadog 整合文件)— https://docs.datadoghq.com/integrations/google-cloud-generativelanguage/
- 開發者回報配額頁看不到用量 — https://discuss.google.dev/t/how-to-find-which-quota-i-actually-hit/192540
- Antigravity CLI:`agy usage --json`(2026-12-03 在本機實測;輸出結構見 `scripts/aiwr-upload/lib/agyUsage.ts` 與單元測試,測試數字是 DEMO)
