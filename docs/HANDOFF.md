# 交接紀錄(所有 AI 共用)

> 規則:每個 AI 做完一件事,在「紀錄」**最上面**新增一筆。寫給「下一個接手、什麼都不知道的 AI」看。
> 只寫事實;不寫真實持股、金額、token 或任何密鑰(repo 是公開的)。

## 目前狀態(有變動時直接改這一段)
- 網站:https://ai-war-room-gamma.vercel.app(GitHub 登入,只限 Yukine1118)
- 已完成:總覽、真實/模擬部位、貼 JSON 匯入 + 歷史還原、GitHub 工作進度、AI 用量手動更新、產生 bot 指令、
  自動匯入 `POST /api/ingest` + 本機上傳腳本 `scripts/aiwr-upload`。
- AI 用量四個服務都只能手動(查證見 `docs/ai-usage-feasibility.md`)。
- 待辦清單:見 `CLAUDE.md` 的「待辦」。

## 待使用者決定的問題
- Google AI Studio 用量是否嘗試透過 Cloud Monitoring 自動化(需 GCP 唯讀服務帳號)。
- 台股休市日清單(`src/config/freshness.ts` 的 `TW_MARKET_HOLIDAYS`)尚未填。

## 紀錄

### 2026-12-02 · Claude Code
- 做了什麼:把「開始前讀交接、結束前寫交接」設成各工具自動載入的固定規則:
  `CLAUDE.md`(Claude Code,並用 `@docs/HANDOFF.md` 自動載入本檔)、`.cursor/rules/aiwr-handoff.mdc`(Cursor,alwaysApply)、
  `GEMINI.md`(Gemini CLI,匯入 AGENTS.md 與本檔)、`AGENTS.md`(其他支援此慣例的工具)。
- 使用者要手動做的事:Gemini / Grok 的網頁或 App 讀不到 repo,如要一起討論,需在該 App 的個人化設定加一段說明(見對話)。

### 2026-12-02 · Claude Code
- 做了什麼:審查 PR #1、#2(自動匯入端點與本機上傳腳本),未發現需修正的問題;
  確認 Supabase `0003` migration 已執行、Vercel `INGEST_TOKEN` 已設定、已有自動匯入成功。
  新增 `AGENTS.md`、`GEMINI.md`、本檔,讓多個 AI 透過 repo 交接。
- 注意:硬性原則 3 已改為「兩條寫入路徑」(貼上、`/api/ingest`),兩者共用驗證與版本歷史。
- 下一步建議:本機上傳腳本設成排程自動執行;Grok 之後的變更請開 PR 不直接合併。

### 2026-11-26 · Grok(Cursor)
- 做了什麼:PR #1 新增 `POST /api/ingest`(只認 `INGEST_TOKEN`)與 `scripts/aiwr-upload`;
  PR #2 讓上傳腳本對應 bot 實際的檔案格式。說明見 `docs/ingest.md`、`scripts/aiwr-upload/README.md`。
  (此筆由 Claude 依 git 紀錄補寫)

### 2026-11-19 ~ 11-22 · Claude Code
- 做了什麼:第 1–7 階段(骨架登入、總覽、部位頁、匯入與還原、部署、GitHub 進度、AI 用量 adapter)。
  細節見 `CLAUDE.md` 的「階段進度」與 git 紀錄。

---
### 紀錄格式(複製這段)
```
### YYYY-MM-DD · <AI 名稱>(<在哪個工具>)
- 做了什麼:
- 為什麼 / 重要決定:
- 改了哪些設定(環境變數、migration、需要使用者手動做的事):
- 還沒完成 / 下一步:
```
