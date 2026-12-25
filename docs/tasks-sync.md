# 任務表同步到首頁(Google Apps Script)

首頁最上面的「等你」、每個案子的進度、各家 AI 手上的事,來自 Google 試算表「AI 任務表」的「任務」分頁。
試算表**維持私人**,不需要分享或發佈;由試算表自己的 Apps Script 定時把內容送到網站。

## 做法比較(2026-12 評估)

| 做法 | 結論 |
|---|---|
| **A. Apps Script 定時 POST 到 `/api/ingest`(採用)** | 免費、在 Google 那邊跑;沿用網站的版本歷史、資料時間、過期警示;試算表維持私人。需要一個 migration 和一把任務專用 token。 |
| B. 網站用 Google 服務帳號直接讀試算表 | 不用 migration,但要開 Google Cloud 專案、把服務帳號金鑰放 Vercel、分享試算表給服務帳號;每次開頁都要等 Google。 |
| C. 把試算表「發佈到網路」 | 任務表會變公開,**不採用**。 |
| D. 本機上傳腳本讀試算表 | 要在電腦處理 Google 登入,電腦沒開就不會更新。 |

## 安全設計

- Apps Script 用的是 **`TASKS_INGEST_TOKEN`(任務專用)**:只能寫任務表,送持股等其他資料會被拒絕(403)。放在試算表裡的 token 就算外洩,也動不到部位資料。
- 這把 token 和本機上傳腳本的 `INGEST_TOKEN` 是不同的兩把。
- 程式(`scripts/tasks-sync/Code.gs`)不含試算表 ID 或 token;案子順序、AI 名單、你的名字放在 Apps Script 的「指令碼屬性」,不進 repo。
- 有變動才送;沒變動時每 20 小時補送一次。網站上「任務表」的資料時間超過 26 小時沒更新會標「資料過期」。

## 你要做的設定(4 步,約 10 分鐘)

> 合併、上線前先看預覽。以下是**決定上線時**才需要做的。

### 1. Supabase:執行 migration 0004

讓資料庫接受「任務表」這種資料。Supabase 專案 `ai-war-room` → SQL Editor → New query →
把 `supabase/migrations/0004_aiwr_tasks_kind.sql` 整份貼上 → Run。可以重跑,不刪資料。
沒執行前,任務表送進來會被拒絕(其他資料不受影響)。

### 2. Vercel:新增 `TASKS_INGEST_TOKEN`

1. 在自己的電腦產生亂碼(不要貼到聊天、不要 commit):`openssl rand -base64 32`
2. Vercel → 專案 `ai-war-room` → Settings → Environment Variables → 新增 `TASKS_INGEST_TOKEN`,
   類型 Secret,環境勾 Production(要用預覽網址測就再勾 Preview)。
3. 重新部署一次。

### 3. 試算表:貼上 Apps Script

1. 打開「AI 任務表」→ 擴充功能 → Apps Script。
2. 把 `scripts/tasks-sync/Code.gs` 全部貼上,存檔。
3. 左邊齒輪「專案設定」→ 最下面「指令碼屬性」→ 新增:

   | 屬性 | 值 | 必填 |
   |---|---|---|
   | `TASKS_INGEST_TOKEN` | 第 2 步產生的亂碼 | ✅ |
   | `OWNER` | 你在「給誰」欄的名字 | 建議 |
   | `CASE_ORDER` | 案子在首頁的順序,用逗號或「、」分開 | 選填 |
   | `AGENTS` | 要列在「各家 AI」的名稱,用逗號或「、」分開 | 選填 |

### 4. 試算表:建立每小時排程

在 Apps Script 上方選 `installHourlyTrigger` → 執行。第一次會問權限(讀這份試算表、連到外部網址),按允許。
接著選 `syncTasks` → 執行一次,幾秒後重新整理網站首頁就會看到真實任務表。

同步失敗時,Google 會寄信通知(Apps Script 的預設行為);錯誤訊息只有 HTTP 狀態,不含任務內容。

## 任務表欄位

必須有這 10 欄(名稱要一模一樣,順序不拘;多的欄位會被忽略):
`編號`、`給誰`、`任務`、`優先`、`狀態`、`一句回報`、`結果連結`、`更新日期`、`案子`、`要你做什麼`。

首頁怎麼判斷:
- **等你**:「要你做什麼」有字;或「給誰」是你、狀態不是「完成」。優先是「高」的放第一區。開放中的 GitHub PR 也算。
- **還沒到日子**:「要你做什麼」開頭寫日期(例如 `12/31 決定…`)且日期還沒到。
- **先放著**:「要你做什麼」開頭寫「先放著」。
- **卡住**:狀態是「卡住」。**很久沒動**:未完成且更新日期超過 7 天。
- 任務開頭寫「交給 X:」時,負責人顯示 X。任務開頭是「聊天進度:」的列,用「一句回報」當名稱。
- 結果連結只接受 `https://`。
