# Claude 額度自動回報

**一句話:** 雲端排程「Claude 額度每日回報」每天 11:41(台北)跑一次 `npm run report:claude-usage`,讀出 Claude Pro 的每週與 5 小時已用 %,送進 `POST /api/ingest`。電腦不用開。

## 怎麼運作
1. 程式用 `claude -p` 送一句最短的話給最小的模型。Claude Code 的回應會附帶額度(`rate_limit_event`),程式直接讀數字,不經過 AI 抄寫。
2. 轉成 `ai_usage`(服務 `Claude Pro`、bot `Claude 用量`、`source: auto`),用「只能寫額度」的 `USAGE_INGEST_TOKEN` 送出。
3. 首頁用資料時間最新的那一筆;手動更新(`/import/usage`)仍可用。超過 26 小時沒有新資料就顯示「舊資料」。

程式在 `scripts/claude-usage/`(`lib.mjs` 轉換、`report.mjs` 執行)。只讀不送:`npm run report:claude-usage -- --dry-run`。

## 限制
- `rate_limit_event` 裡的百分比**沒有正式文件**(2026-12-28 用 Claude Code 2.1.358 實測有)。格式變了程式會報錯、不送,不會猜。
- 每次會用掉一點點 Claude 額度:2026-12-29 試跑,以定價估算,整個工作階段(Haiku)約 0.0042 美元,加上程式問的那一句約 0.0006 美元。
- 排程不會自動帶 repo,所以每次先 `git clone` 公開的預設分支再執行。預設分支改名或 repo 改成私人時,要一起改排程。
- 只適用 Pro / Max 登入,用 API key 時沒有這份資料。

## 鑰匙
`USAGE_INGEST_TOKEN` 只能寫 `ai_usage`,送持股、任務或其他資料都回 403,整批不寫。同一個值放兩個地方,**都由使用者自己貼,不經過對話**:
- Vercel → `ai-war-room` → Environment Variables(Production、Sensitive)。
- 雲端環境的 Network secrets,主機 `ai-war-room-gamma.vercel.app`。由網路代理自動加到請求上,程式和 AI 都看不到內容。

## 上線流程(2026-12-29 全部完成;留著給重做時參考)
| 步驟 | 誰做 | 怎麼確認 | 怎麼退回 |
|---|---|---|---|
| 1. 產生一組 40 字以上的英數亂碼,貼到 Vercel `USAGE_INGEST_TOKEN` | 使用者 | Vercel 看得到變數名稱 | 刪掉變數 |
| 2. 合併到預設分支(會自動部署) | Claude | 部署 READY | revert |
| 3. 建立專用雲端環境,允許連到網站 | Claude 提出,使用者按同意 | 環境清單看得到 | 刪掉環境 |
| 4. 在 Network secrets 貼同一組亂碼 | 使用者 | 顯示已設定 | 刪掉該筆 |
| 5. 手動跑一次 | Claude | 印出「已送出」,首頁 Claude 顯示「剛剛」 | 匯入歷史可還原 |
| 6. 建立每天一次的排程(11:41 台北,Haiku) | Claude | 隔天首頁時間有更新 | 關掉排程 |
