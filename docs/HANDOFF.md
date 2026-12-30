# 交接紀錄(所有 AI 共用)

> 規則:每個 AI 做完一件事,在「紀錄」**最上面**新增一筆。寫給「下一個接手、什麼都不知道的 AI」看。
> 只寫事實;不寫真實持股、金額、token 或任何密鑰(repo 是公開的)。

## 目前狀態(有變動時直接改這一段)
- 網站:https://ai-war-room-gamma.vercel.app(GitHub 登入,只限 Yukine1118)
- 已完成:總覽、真實/模擬部位、貼 JSON 匯入 + 歷史還原、GitHub 工作進度、AI 用量手動更新、產生 bot 指令、
  自動匯入 `POST /api/ingest` + 本機上傳腳本 `scripts/aiwr-upload`。
- AI 用量:Claude Pro 由雲端排程每天 11:41(台北)自動回報(見 `docs/claude-usage.md`);Gemini Pro、Google AI Studio 手動;Antigravity 由本機 `agy usage --json` 自動上傳(和 Gemini App 不同池);Grok Premium 完整額度手動,Bot 部分可 `source: auto`。自動過期門檻 26 小時,手動 24 小時。收集程式不在這個 repo。
- 首頁(額度 → 等你 → 卡住 → AI 在做)已上線;任務表由試算表 Apps Script 每小時同步。
- 待辦清單:見 `CLAUDE.md` 的「待辦」。

## 待使用者決定的問題
- Google AI Studio 用量是否嘗試透過 Cloud Monitoring 自動化(需 GCP 唯讀服務帳號)。
- 台股休市日清單(`src/config/freshness.ts` 的 `TW_MARKET_HOLIDAYS`)尚未填。

## 紀錄

### 2026-12-29 · Claude(Duet 任務,PR #11 審查修正,未合併)
- 做了什麼:依 agy 2026-12-28 審查修正(只動上傳腳本、測試、文件):
  - 第 1 條:前面的預設標題表頭不符時,會繼續試後面的預設標題,都不行才報錯。
  - 第 2 條:「持股體檢」改用嚴格比對,只看標題正下方的表格;模擬、昨日、摘要這類標題不算。
  - 第 3、4 條:沒有可送資料時的結束碼跟著失敗狀態;跳脫的半形括號、全形數字也對得到。
  - 第 7 條:補 4 種邊界測試。第 8 條:併入正式分支,解開本檔衝突。
- 沒做:第 5 條(全部失敗時的訊息格式)、第 6 條(既有的 4 處錯誤訊息會帶代號)是可選項,留給下一次。
- 改了哪些設定:沒有環境變數或 migration。
- 還沒完成 / 下一步:請 agy 複審;使用者同意才合併。箱上要同步的檔案仍是 `scripts/aiwr-upload/lib/` 的 `config.ts`、`frontmatter.ts`、`map.ts`、`run.ts`(加上 12-28 那筆的 `agyUsage.ts`)。

### 2026-12-29 · Claude Code(Claude 額度排程已開)
- 做了什麼:使用者貼好 Network secret 後手動試送成功;經使用者同意建立雲端排程「Claude 額度每日回報」(每天 11:41 台北、Haiku、環境 `totalview`),並試跑一次成功,資料庫已收到。
- 為什麼 / 重要決定:使用者選每天一次(不是兩次);過期門檻 26 小時,一次夠用。排程不會自動帶 repo,所以每次先下載公開的預設分支再執行。
- 改了哪些設定:使用者帳號的雲端排程與環境 `totalview`(都不在 repo)。沒有 migration。
- 還沒完成 / 下一步:無。Antigravity、Grok 已在 2026-12-29 恢復自動更新;Gemini Pro 仍要手動。

### 2026-12-28 · Claude Code(Claude 額度自動回報,經使用者同意合併上線;排程還沒開)
- 做了什麼(兩個 commit):
  - Claude Pro 額度自動回報:`scripts/claude-usage` 用 `claude -p` 讀回應附帶的額度(`rate_limit_event`),送 `/api/ingest`。新增額度專用 `USAGE_INGEST_TOKEN`(只能寫 `ai_usage`,其他 403)。首頁的 5 小時額度過了重置時間就不顯示。
  - 修 Antigravity / Grok 額度 12/10 起停更:`agy usage --json` 對完全沒用過的桶會省略 `reset_time`,`agyUsage.ts` 因此報錯,箱上合併步驟連 Grok 一起卡住。現在沒用過的桶可以缺 `reset_time`,用過卻缺仍報錯。
- 為什麼 / 重要決定:額度由程式讀官方數字,不讓 AI 自己估。百分比的格式沒有正式文件,變了就報錯不送。
- 改了哪些設定:Vercel `USAGE_INGEST_TOKEN`(Production)已由使用者設定;使用者帳號下已建立專用雲端環境 `totalview`。上線步驟見 `docs/claude-usage.md`。沒有 migration。
- 還沒完成 / 下一步:Network secret 貼到雲端環境 `totalview` → 手動試送一次 → 使用者同意後建立排程。箱上(網站維護)要做:同步 `scripts/aiwr-upload/lib/agyUsage.ts`;`collect-usage.sh` 改成 agy 失敗時仍寫入 Grok,並把失敗記進 `last_run.log` / `status.json`。和 PR #11 只會在本檔衝突(兩邊都保留)。

### 2026-12-27 · Claude Code(首頁第二次改版,經使用者同意上線)
- 做了什麼:使用者用三輪版面測試(私人頁面,範例資料)選出首頁版面,做進網站。AI 額度移到最上面排成一排;急的「等你」放大(最多 3 件);卡住自己一塊;AI 在做寫「做到哪」(任務表的一句回報,沒寫就顯示無資料)。很久沒動、每個案子、還沒到日子收在最下面。「各家 AI」卡片拿掉,併進 AI 在做(手上沒事的 AI 列在最後一行)。
- 為什麼 / 重要決定:使用者的介面喜好寫在 `CLAUDE.md`「專案是什麼」,之後改介面先看那段。全站配色改藍、沒選過主題時預設暗色;選「跟隨系統」現在會存成 `system`(以前是不存)。
- 改了哪些設定:沒有環境變數或 migration。
- 還沒完成 / 下一步:使用者用真實資料看過後,再決定要不要微調。要退回就 revert「首頁第二次改版」那個 commit。

### 2026-12-27 · Claude Code(首頁任務版上線完成)
- 做了什麼:使用者跑 `checkTasks` 摘要正常(44 列、欄位齊全)、Vercel `TASKS_INGEST_TOKEN` 已設定(Production)後,經使用者同意合併 PR #12(squash,`e4473b5`),正式站自動部署成功。使用者執行 `syncTasks` 與 `installHourlyTrigger`;資料庫已收到 bot「任務表」kind `tasks` 一份(44 列,來源 ingest),正式站紀錄無錯誤。
- 改了哪些設定:正式站上線新首頁;試算表 Apps Script 每小時排程已建立(在使用者的 Google 帳號,不在 repo)。
- 還沒完成 / 下一步:無。可選:GitHub OAuth App 的預覽 Redirect URI 若有加,可以留著或刪掉;分支 `feat/home-tasks-preview` 可刪。

### 2026-12-27 · Claude Code(上線第 2 步改法)
- 做了什麼:使用者用終端機產生 token 失敗(Windows 沒有 openssl / 可能用平板),Apps Script 新增 `createTasksToken`:產生 64 字亂碼存進指令碼屬性並印一次,讓使用者貼到 Vercel。`docs/tasks-sync.md` 第 2 步改用它(保留 Mac / PowerShell 指令當替代)。
- 改了哪些設定:沒有。
- 還沒完成 / 下一步:使用者貼 Apps Script → `createTasksToken` → 貼 Vercel → 設其他屬性 → `checkTasks` 回報摘要後,合併 PR #12。

### 2026-12-25 · Claude(Duet 任務,分支 `fix/aiwr-upload-source-isolation`)
- 做了什麼:用 2026-11-27～12-24 共 7 份盤後主報的雲端副本離線試跑上傳腳本(只 dry-run,沒連正式站),修正兩個問題:
  - 一個來源失敗不再讓整批停下。`buildReports` 每個來源各自處理,失敗的記在 `failures`,其他照送。新結束碼 2 = 部分失敗;1 = 什麼都沒送。真實持股缺現價時持股整段不送,不會用空白現價蓋掉上一版。
  - 收盤價標題:檔數(六檔、七檔)、全半形括號、`MI\_INDEX` 寫法不同都算同一個;預設標題多認「持股體檢」,排最後。
- 為什麼 / 重要決定:這會取代 12-24 紀錄第 1 項的「整次上傳不送」。持股仍不會送半套,失敗仍會是非 0 結束碼。
- 改了哪些設定:沒有環境變數或 migration。
- 還沒完成 / 下一步:等使用者審查 PR。合併後箱上執行副本要同步 `scripts/aiwr-upload/lib/config.ts`、`frontmatter.ts`、`map.ts`、`run.ts`;換之前先確認箱上呼叫上傳的腳本把所有「不是 0」的結束碼都當失敗(不是只看 1),再用箱上真正的檔案 dry-run。雲端副本沒有 frontmatter,和箱上報告不是同一份檔,所以箱上仍要自己試跑一次。

### 2026-12-25 · Claude Code(上線第 1 步)
- 做了什麼:經使用者同意,在正式資料庫執行 migration 0004(`aiwr_items_kind_check` 加入 `tasks`),查詢確認已生效;安全建議只有原本刻意的 RLS INFO。
- 改了哪些設定:正式資料庫 kind 允許清單多了 `tasks`。舊版正式站程式會忽略這種資料,畫面不變。
- 還沒完成 / 下一步:使用者做第 2 步(Vercel 加 `TASKS_INGEST_TOKEN`)與第 3 步(試算表貼 Apps Script、跑 `checkTasks`),回報後再合併 PR #12(使用者已同意這個順序)。

### 2026-12-25 · Claude Code(分支 `feat/home-tasks-preview`,上線準備,未執行任何上線步驟)
- 做了什麼:使用者確認版面後,備妥 PR #12 的上線。`docs/tasks-sync.md` 改成依序的上線流程(誰做、做完怎麼確認、怎麼退回)。Apps Script 新增 `checkTasks`:讀真實任務表、只印數字與編號的摘要,不送出、不需要 token。
- 查到的事:預覽網址有 Vercel 登入保護(ssoProtection: all_except_custom_domains),Apps Script 送不進預覽,所以不做「送到預覽試跑」,改用 `checkTasks`。正式資料庫目前的 kind 檢查叫 `aiwr_items_kind_check`,現有資料都在允許清單內,migration 0004 可以直接套用(只讀查詢確認,未執行)。PR #12 可乾淨合併、Vercel 檢查通過,基底分支沒有新 commit。
- 改了哪些設定:沒有。migration 0004、Vercel `TASKS_INGEST_TOKEN`、Apps Script、合併 PR 都等使用者同意。
- 還沒完成 / 下一步:等使用者一次回覆要不要執行上線步驟(見 `docs/tasks-sync.md`「上線流程」)。

### 2026-12-25 · Claude Code(分支 `feat/home-tasks-preview`,草稿 PR,未合併)
- 做了什麼:把「作戰室首頁草圖」做進首頁。最上面「等你」(任務表 + 開放中的 GitHub PR,高優先先列)、還沒到日子、每個案子(可篩選、點開看細項)、各家 AI、卡住或很久沒動;最下面縮小版 AI 額度(過期寫「舊資料」不顯示數字)。bot 停住才在首頁提醒;bot 閉環移到 `/portfolio/paper#bots`(拿掉每天相同的樣本外提醒);完整 AI 額度卡片移到 `/import/usage`;commit / issues 清單拿掉。
- 資料來源:比較 4 種做法後選「試算表 Apps Script 有變動才 POST `/api/ingest`(閒置每 20 小時補送)」。新增 `tasks` 資料區塊、任務專用 `TASKS_INGEST_TOKEN`(只能寫 tasks,其他 403)、`scripts/tasks-sync/Code.gs`、`docs/tasks-sync.md`。案子順序、AI 名單、使用者名字放 Apps Script 指令碼屬性,不進 repo。
- 為什麼 / 重要決定:repo 公開,所以程式、測試、PR 都不含試算表 ID、案子名稱或任務內容;DEMO 全是虛構。正式站沒有任務資料時顯示「無資料」,預覽 / 本機用 DEMO。修正草圖一個小問題:案子只剩「先放著」的事時,原本不會顯示「先放著」。
- 改了哪些設定:**都還沒做**。上線前要:Supabase 執行 `supabase/migrations/0004_aiwr_tasks_kind.sql`;Vercel 加 `TASKS_INGEST_TOKEN`;試算表貼 Apps Script 並設指令碼屬性、建排程(步驟見 `docs/tasks-sync.md`)。預覽網址要能登入,GitHub OAuth App 要加預覽網址的 Redirect URI(見 PR 說明)。
- 還沒完成 / 下一步:等使用者看預覽、決定是否合併。草稿 PR #11 未動。

### 2026-12-24 · Claude Code(分支 `fix/aiwr-batch1-items-1-2-3-4-7`,審查修正,未 push)
- 做了什麼:依 agy 審查 R1–R6 修正。第 1 項的修正(R1、R2)用 fixup 併回第 1 項的 commit,第 1 項仍只有一個 commit;R3–R6 是另一個「審查修正」commit。
  - R1:報告表格收盤是 N/A、暫停交易、0 以下這類不是有效數字的值,不再在讀表格時丟出帶代號的錯;先記下來,價格檔有值就用價格檔,沒有的才算「收盤不是有效數字」失敗。沒持有的代號不影響。
  - R2:`findCloseTable` 要在對到的標題底下真的找到含代號欄、收盤欄的表格才算找到,否則繼續找下一個標題;空白標題回 null;設定檔 `price_table.heading` 先 trim 再要求非空。找不到時訊息改成「找不到標題「…」底下的收盤價表格」。
  - R3:`tests/unit/portfolio-view.test.ts` 的 `block()` 改成只取那個元素(到對應的結束標籤),並確認改壞元件時原本的斷言會失敗。
  - R4:持股區、資產曲線區各自看自己的 `isDemo`;總資產區仍要兩者都不是 DEMO。
  - R5:只改註解:模擬頁每個 bot × 幣別都當成獨立資金池,兩列以上就不合計(含同一策略兩個幣別),補測試固定這個行為。
  - R6:「產生 bot 指令」選了帳戶時,規則只列有勾的區塊。
- 改了哪些設定:沒有環境變數或 migration。
- 還沒完成 / 下一步:等網站維護開 PR。箱上上傳執行副本要同步的檔案不變(`lib/config.ts`、`frontmatter.ts`、`map.ts`)。

### 2026-12-24 · Claude Code(分支 `fix/aiwr-batch1-items-1-2-3-4-7`,未 push)
- 做了什麼:未完成功能清單第 1、2、3、4、7 項,共 3 個 commit。
  - 第 1 項(上傳腳本):`price_table.heading` 不寫時同時認新標題「持股六檔（證交所 MI_INDEX）」和舊標題「持股六檔收盤（證交所）」;寫了只找那一個。有價格來源時,找不到標題、收盤空白、對不到收盤價 → 送出前丟錯,整次上傳不送(所有來源都不送)、結束碼 1。訊息只寫檔數與原因。
  - 第 2 項:部位頁「總資產」依幣別分組、每個策略(bot)一列,不相加策略;台幣合計在模擬頁多個策略時不算,真實頁要每列都有總資產和匯率才算(`strategyTotals`、`twdTotal` 在 `src/lib/portfolio.ts`)。
  - 第 3 項:手機持股卡片顯示 bot;清單 key 改成 bot + 代號(`positionKey`)。
  - 第 4 項:真實頁且非 DEMO 時,沒持股的市場寫「尚未接入」,沒快照寫「真實帳戶沒有資產快照」。
  - 第 7 項:「產生 bot 指令」勾了交易紀錄或資產快照、沒勾持股時,要選真實/模擬;沒選就在指令最前面和規則裡提醒確認 account(範例暫填 paper 當佔位,仍可通過匯入檢查)。
- 為什麼 / 重要決定:各模擬策略起始資金獨立,所以不合計。vitest 改用自動 JSX runtime,才能用 `renderToStaticMarkup` 做元件測試(`tests/unit/portfolio-view.test.ts`)。
- 改了哪些設定:沒有環境變數或 migration。
- 還沒完成 / 下一步:等審查後由網站維護開 PR。箱上上傳執行副本要同步 `scripts/aiwr-upload/lib/config.ts`、`frontmatter.ts`、`map.ts`;箱上設定檔若寫了舊 `price_table.heading`,要拿掉或改新標題,否則會失敗。「尚未接入」只依「這個市場有沒有真實持股」判斷,分不出「已接入但全部賣光」。

### 2026-12-23 · Claude Code 寫、網站維護驗證
- 做了什麼:zod 3.25.76 → 4.6.7(修 GHSA-mrhx-c7xc-m3w5,3.x 沒有修正版),移除 `zod-to-json-schema`。
  `schema.ts` 的 `required_error`/`invalid_type_error`/`errorMap` 改成 v4 `error`;`parse.ts` 不再靠 v3 的 `issue.received`,改從原始 JSON 依 path 取值;
  新增 `src/lib/zodV3Messages.ts`(沒有自訂訊息時沿用 v3 英文字句、v3 superRefine 執行時機、拿掉 v4 型別錯誤後多跑出來的檢查錯誤);`gen-json-schema.ts` 改用 `z.toJSONSchema()`;新增測試 `tests/unit/zod-messages.test.ts`。
- 為什麼 / 重要決定:錯誤訊息與 `docs/aiwr-v1.schema.json` 維持和 v3 一樣(schema 檔逐位元組相同)。上傳腳本的 `endpoint` 改用自己的 `new URL()` 檢查,不改寫網址。
- 改了哪些設定:沒有環境變數或 migration。
- 已知差異(只影響錯誤訊息或極端值):`strategies.items[].trades` 超過安全整數(2^53)時 v4 會拒絕,v3 接受;數字欄位填 1e999 這類無限大時,訊息從「Number must be finite」變成「應該是數字(不要加引號或單位)」;trades 是負的非整數時少一條「不能小於 0」。
- 合併後:箱上上傳執行副本要同步 `scripts/aiwr-upload/lib/*`、`src/lib/import/schema.ts`、新檔 `src/lib/zodV3Messages.ts`、`package.json` 與 lock,並重新 `npm ci`。

### 2026-12-08 · Grok(Cursor)
- 做了什麼:策略績效的交易次數改為只算成交列。`mapTrades` 回傳的 `count` 原本是交易檔列數(取消列也被算進去);現在在略過取消列時用同一個 `isCancelledSide` 不計入。`tw_paper` 與 `crypto_paper` 都用這個 `count`。網站端沒有重算。單元測試在 `tests/unit/aiwr-upload.test.ts`:有取消列時扣掉,沒有取消列時(含水位已送過的)數字不變。
- 為什麼 / 重要決定:交易數要表示成交筆數。判斷不另寫一份,沿用 PR #5 的 `CANCELLED_SIDE`。水位已送過的成交仍算,只有取消列不算。
- 改了哪些設定(環境變數、migration、需要使用者手動做的事):沒有。沒有動部署設定。箱上執行副本要同步 `scripts/aiwr-upload/lib/map.ts`(說明在同目錄 `README.md`)。
- 還沒完成 / 下一步:等使用者審查 PR 再合併,不要直接合併。合併後把上述檔案同步到箱上 `/workspace/shared-tools/aiwr-upload/app`,再跑一次上傳,畫面上的交易數才會更新。

### 2026-12-08 · Grok(Cursor)
- 做了什麼:`scripts/aiwr-upload` 的 `mapTrades` 在欄位檢查之前略過沒成交的取消列。方向符合 `^(?:(?:buy|sell)[_-]?)?cancel(?:l?ed)?$`(不分大小寫,`-` / `_` 不拘,例如 BUY_CANCEL、sell-cancel、Cancelled)就 `continue`。真正的 buy/sell 缺時間、代號、方向、數量或價格仍報錯;其他看不懂的方向仍報錯。單元測試在 `tests/unit/aiwr-upload.test.ts`。
- 為什麼 / 重要決定:台股模擬交易室帳本有 BUY_CANCEL 這類列,數量與價格是空白,原本的欄位檢查會整次上傳失敗。箱上執行副本已在 2026-12-08 套用同一 patch 並上傳成功;這個 PR 只讓公開 repo 同步,沒有改其他上傳邏輯。
- 改了哪些設定(環境變數、migration、需要使用者手動做的事):沒有。沒有動部署設定。
- 還沒完成 / 下一步:等使用者審查 PR 再合併,不要直接合併。

### 2026-12-03 · Grok(Cursor)
- 做了什麼:總覽「AI 額度」加上第五張卡 Antigravity(週額度是主數字,5 小時桶是第二行)。上傳腳本新增 `ai_usage` 來源,可讀本機 JSON 或 `agy usage --json`;檔案缺失或無效只警告,不擋持股上傳。自動用量過期門檻從 15 分鐘改成 26 小時。`/import/usage` 文案改成:Claude Pro、Gemini Pro、Google AI Studio 手動;Antigravity 與 Grok Bot 部分可自動。
- 為什麼 / 重要決定:2026-12-03 實測 Antigravity CLI 和 Gemini App 不是同一個額度池,所以 Gemini Pro 維持手動。Grok 完整額度仍沒有公開 API,只允許既有的 `source: "auto"` 並用 note 說明只含 Bot,沒有新增必填欄位。5 小時桶是選填 `used_pct_5h` / `reset_at_5h`,舊資料仍過 schema。1970/epoch 的 reset 不寫。3p 桶不另開卡片。手動儲存 Antigravity 只寫週額度,不把舊的 5 小時數字標成剛剛看到的。
- 改了哪些設定(環境變數、migration、需要使用者手動做的事):沒有新環境變數,也沒有 Supabase migration(`aiwr_items.key` / `payload` 沒有服務名稱的 check)。本機要自己跑收集程式,把 `usage/latest.json` 寫在設定檔旁邊(該目錄已 gitignore)。收集程式不在這個 repo。
- 還沒完成 / 下一步:等使用者審查 PR 再合併。Google AI Studio 是否改走 Cloud Monitoring 仍未決定。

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
