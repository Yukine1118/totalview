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

## 上線流程(依序做;每一步做完再做下一步)

> 預覽網址有 Vercel 登入保護,Apps Script 送不進去,所以「真實任務表」改用第 3 步的 `checkTasks`(只檢查、不送出)試跑。
> 標「需同意」的步驟,Claude 可以代做,但要使用者先點頭。

| # | 步驟 | 誰做 | 做完會怎樣 / 怎麼確認 |
|---|---|---|---|
| 0 | (選做)GitHub OAuth App 加預覽網址的 Redirect URI(見 PR #12 說明),在預覽看 DEMO 版面 | 使用者 | 能登入預覽 |
| 1 | Supabase 執行 `supabase/migrations/0004_aiwr_tasks_kind.sql` | Claude 代做(需同意)或使用者在 SQL Editor 貼上 | 資料庫接受「任務表」。現在的正式站程式會忽略這種資料,畫面不變 |
| 2 | 試算表貼 Apps Script,執行 **`createTasksToken`**(自動產生 token 並存好),把執行記錄裡那一行貼到 Vercel 新增 `TASKS_INGEST_TOKEN`(Secret,勾 Production) | 使用者(token 不經過對話;不需要終端機) | 第 4 步合併時的自動部署會讀到它 |
| 3 | 設其他指令碼屬性,執行 **`checkTasks`**,看「執行記錄」的摘要 | 使用者 | 摘要只有數字和編號:欄位是否齊全、列數、哪些列沒填案子/編號、大小是否超過上限。**不會送出任何東西** |
| 4 | 合併 PR #12 | Claude 代做(需同意)或使用者按 Merge | 正式站換成新首頁(任務區先顯示「任務表還沒接上」,PR 仍會出現在「等你」) |
| 5 | Apps Script 執行 `syncTasks` 一次,再執行 `installHourlyTrigger` | 使用者 | 正式首頁出現真實任務表;之後每小時檢查一次 |
| 6 | 確認正式站紀錄沒有錯誤、資料庫收到任務表、更新交接紀錄 | Claude | — |

萬一要退回:在 GitHub 對合併的 PR 按 Revert,或在 Vercel 把正式站切回上一個部署(Instant Rollback)。migration 0004 只放寬允許清單,留著不影響舊程式;要停止同步就到 Apps Script 刪掉排程。

### Supabase migration 0004 怎麼手動執行

Supabase 專案 `ai-war-room` → SQL Editor → New query → 把 `supabase/migrations/0004_aiwr_tasks_kind.sql` 整份貼上 → Run。可以重跑,不刪資料。

### token 怎麼產生、怎麼加到 Vercel(不需要終端機)

1. 先照下面「Apps Script 怎麼裝」的第 1–2 步把程式貼好。
2. Apps Script 上方選 `createTasksToken` → 執行(第一次會問權限,按允許)。它會產生一組 64 字的亂碼,自動存進「指令碼屬性」的 `TASKS_INGEST_TOKEN`,並在下方「執行記錄」顯示一次。
3. 複製執行記錄裡那一整行亂碼(不要貼到聊天)。
4. Vercel → 專案 `ai-war-room` → Settings → Environment Variables → 新增 `TASKS_INGEST_TOKEN`,類型 Secret,勾 Production,Value 貼上,Save。不用自己重新部署:合併 PR 時的自動部署就會讀到。

想用終端機自己產生也可以:Mac / Linux 用 `openssl rand -base64 32`;Windows PowerShell 用
`[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))`。產生後要同時貼到 Vercel 和指令碼屬性。

### Apps Script 怎麼裝

1. 打開「AI 任務表」→ 擴充功能 → Apps Script。
2. 把 `scripts/tasks-sync/Code.gs` 全部貼上,存檔。
3. 左邊齒輪「專案設定」→ 最下面「指令碼屬性」→ 新增:

   | 屬性 | 值 | 必填 |
   |---|---|---|
   | `TASKS_INGEST_TOKEN` | 執行 `createTasksToken` 會自動填好,不用手動加 | ✅ |
   | `OWNER` | 你在「給誰」欄的名字 | 建議 |
   | `CASE_ORDER` | 案子在首頁的順序,用逗號或「、」分開 | 選填 |
   | `AGENTS` | 要列在「各家 AI」的名稱,用逗號或「、」分開 | 選填 |

4. 試跑(第 3 步):上方選 `checkTasks` → 執行。第一次會問權限(讀這份試算表),按允許。下方「執行記錄」會出現摘要。
5. 正式上線(第 5 步,PR 合併後):選 `syncTasks` → 執行(會再問「連到外部網址」的權限);再選 `installHourlyTrigger` → 執行,建立每小時排程。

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
