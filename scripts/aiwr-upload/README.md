# aiwr-upload

把本機 bot 檔案編成 `aiwr/v1`,POST 到 AI 作戰室的 `/api/ingest`。

怎麼設定 token、怎麼在 Supabase 建欄位,見 [docs/ingest.md](../../docs/ingest.md)。
這裡只說明**檔案要長什麼樣**。範例數字都在 `fixtures/demo/`,標了 DEMO,不是真的部位。

```bash
npm run upload:aiwr -- --config ./aiwr.upload.json --dry-run
npm run upload:aiwr -- --config ./aiwr.upload.json
```

Token 用環境變數 `AIWR_INGEST_TOKEN`。設定檔裡如果出現 token、secret、password、api_key 這類欄名,程式會拒絕執行。

## 共通規則

- 檔案裡沒有的數字就送 `null`,或整段省略。不用現在時間,也不用起始資金填現金或總資產。
- 持股的 `as_of` 是這一筆持股快照的時間。`price_as_of` 是價格自己的時間。進場日(`entry_date`)不會拿去填價格時間。
- 只有日期、沒有時分的時候:
  - 加密貨幣(含日 K、`last_processed_date`)→ 當天 `00:00 UTC`
  - 台股(含收盤價、權益日期)→ 當天 `13:30+08:00`
  - 已經寫好時區的時間原樣保留。
- 幣別來自設定(`USDT` / `TWD`)。檔案裡若有幣別欄且不一樣,就停止,不換算。
- 欄位可以改名。在來源上加 `columns`,例如 `{ "symbol": "代號", "qty": "股數" }`。沒寫的欄名仍會試下面的別名。
- 數量、成本、價格若帶單位(像 `3000股`)會失敗,不會把字去掉硬送。
- 模擬策略的 bot 名稱是 `父bot/策略名`。父 bot 只含 `bot_status`、`strategies`、`summary`。
- 報酬率 = 最新權益 / `start_capital` − 1。沒有權益就是 `null`。檔案裡的 `cum_return` 不直接拿來當報酬(單位可能是比例,不猜)。
- 最大回撤由權益序列計算。檔案裡的 `max_drawdown` / `max_dd` 不直接送(同樣不猜單位)。
- 交易次數是這個策略在交易檔裡的成交列數(含水位已送過的)。BUY_CANCEL、SELL_CANCEL、cancelled 這類沒成交的列不算(和略過取消列共用同一個判斷)。沒有交易檔就是 `null`;檔案在、但沒有成交列,就是 `0`。
- 曲線最多 400 點,資產快照最多送最近 500 筆。
- 交易水位依「每個策略自己的 bot」分開記。成功送出後才記住;`--dry-run` 和失敗都不更新。
- 共用 CSV 若有 `strategy` 欄(名稱可用 `strategy_column` 改),只送該策略的列。沒有這個欄,就整份都算這個策略。
- 路徑若用 `../` 跑出該來源的 `root`,會失敗。

## 失敗時會怎樣

每個來源(`sources` 裡的一項)各自獨立。一個來源的檔案有問題,只有它不送,而且不會只送一半;網站上它的資料停在上一版。

| 結束碼 | 意思 | 水位檔 |
|---|---|---|
| 0 | 全部來源都處理完 | 更新 |
| 2 | 有來源失敗,其他來源已送出。螢幕上每個失敗的來源一行「失敗:…」 | 只記已送出的交易 |
| 1 | 什麼都沒送:設定檔有錯、所有來源都失敗、網路或伺服器拒絕 | 不更新 |

例行工作請把「不是 0」都當成要通知,不要只判斷 1。`--dry-run` 用同一套結束碼(但都不送、不更新水位檔)。

例外:同一個 bot 的同一種資料有兩個來源、或組出來的資料不符合 `aiwr/v1`,是設定或程式問題,仍然整次停止(結束碼 1)。

## crypto_paper

帳本 `ledger/<策略>.json`(路徑寫在每個策略的 `ledger`):

```json
{
  "cash": 8000,
  "positions": {
    "BTCUSDT": { "qty": 0.02, "avg_price": 100 }
  },
  "equity": 10500,
  "sleeve_target_frac": {},
  "pending": {},
  "last_processed_date": "2026-11-25"
}
```

- `positions` 是**以代號為鍵的物件**。空倉寫 `{}`。舊的陣列形式也還讀得懂。
- `avg_price` 是單位成本。`sleeve_target_frac`、`pending` 以及其他沒列在上面的鍵都會忽略,不送出。
- `last_processed_date` 是持股快照日,送成當天 `00:00 UTC`。
- 有 `equity_daily.csv` 就用它當資產曲線,而且**多個策略共用一份**,用 `strategy` 欄篩。欄位:`date,strategy,equity,daily_pnl,cum_return,max_drawdown,data_flag`。只讀 date / strategy / equity。沒有 cash 欄,所以曲線上的現金不從這裡編。
- 帳本的 `cash` 只加在「日期等於 `last_processed_date`」的那一筆快照上。其他日子的現金不補。
- 帳本 `equity` 若和 CSV 最後一列不同,以 CSV 為準並在螢幕警告。沒有 CSV 才用帳本的 equity。
- `trades.csv` 也是多策略共用:`date,strategy,symbol,side,qty,price,fee,slippage,reason`。`slippage` 不加進手續費。`reason` 有字才送進 `note`。
- 日 K:`ohlc_dir` 裡的檔名由 `ohlc_filename` 決定,預設 `{symbol}_1d.csv`(欄位 `date,open,high,low,close,volume`)。用最新一列的 `close`,時間是該日 `00:00 UTC`。沒有檔就把現價和 `price_as_of` 設成 `null`。

設定鍵:`type`,`parent_bot`,`root`,`strategies[].name`,`strategies[].ledger`,以及可選的 `currency`,`start_capital`,`trades`,`equity_daily`,`ohlc_dir`,`ohlc_filename`,`strategy_column`,`report`,`columns`,`ledger_keys`。

## tw_paper

三個檔多策略共用,用 `strategy` 欄切開:

- `positions.csv`:`strategy,code,market,shares,cost,entry_date,entry_price,last_close`
  - `code` → 代號,`shares` → 數量,`entry_price` → 單位成本(有這個欄就用它,不把 `cost` 再除一次)。
  - `entry_date` 不送、也不拿去當價格時間。
  - `last_close` 的 `price_as_of`,以及整份持股的 `as_of`,都是該策略 `equity.csv` 最新 `date` 的 `13:30+08:00`。這個策略沒有權益列時,改用整份 equity.csv 最新的日期,並警告。
  - 這個策略現在沒有持股(沒有列,或股數是 0)是正常的:送空的 `positions`,不算失敗。
- `equity.csv`:`date,strategy,cash,market_value,equity,n_pos,cum_fee,cum_tax,cum_div,max_dd`
  - 只送 date、cash、equity。稅費、股利、max_dd 不送。
- `trades.csv`:`date,strategy,code,side,shares,open,price,notional,fee,tax,cash_after,pnl,reason`
  - 成交價用 `price`,不用 `open`。手續費用 `fee`,不加 `tax`。`reason` 有字才進 `note`。只有日期的成交時間是當天 `13:30+08:00`。

設定鍵:`type`,`parent_bot`,`root`,`strategies[].name`,`positions`,`equity`,`trades`,以及可選的 `currency`,`start_capital`,`strategy_column`,`report`,`columns`。某個策略也可以自己覆寫 `positions` / `equity` / `trades` 路徑。

## tw_real

`holdings.csv`:`code,name,shares,avg_cost,status,source,as_of`

- `code` 代號、`shares` 股數、`avg_cost` 單位成本、`name` 名稱。`status`、`source` 不送。
- 持股 `as_of` 用檔案的 `as_of`(只有日期就是當天 `13:30+08:00`)。這是成本/持股時間,不會抄去當價格時間。
- 沒有 `shares` 就失敗,不會假設 1 股。

收盤價可以來自報告裡的表格(可選,和 CSV `prices` 二擇一或同時給;同一代號以報告為準):

```markdown
## 持股六檔（證交所 MI_INDEX）

| 代號 | 名稱 | 收盤 | 漲跌 | 漲跌% |
| --- | --- | --- | --- | --- |
| 9999 | DEMO | 18 | 1 | 5 |
```

- 標題、代號欄、收盤欄用 `price_table.heading` / `price_table.symbol` / `price_table.close`。代號欄、收盤欄不寫就是上面這組。
- 標題比對是「完全相同或包含」,檔數不同(六檔、七檔)、全形或半形括號都算同一個。**不寫 `heading`** 時依序找新標題「持股六檔（證交所 MI_INDEX）」、舊標題「持股六檔收盤（證交所）」(股市日報 2026-11-30 起換成新標題)、盤後主報完整版的「持股體檢」,先找到能用的表格為準。「持股體檢」字少容易誤認,比對比較嚴:前面只能有編號、後面只能接括號說明,而且只看標題正下方的表格,不看小標題底下(「模擬持股體檢」「持股體檢（昨日）」都不算)。**寫了 `heading`** 就只找那一個,不會再去找預設標題。`heading` 不能是空白。
- 標題底下要真的有含代號欄、收盤欄的表格才算找到;對到的標題底下沒有這種表格(例如只是摘要小標),會繼續往後找下一個對得到的標題。標題底下的表格缺代號欄或收盤欄,會先試其他預設標題,都沒有能用的才失敗並列出表頭。
- 報告表格的收盤是空白、`-` / `--`、或不是有效數字(例如 `N/A`、`暫停交易`、0 以下)時,這一檔不採用報告的值;價格檔有值就用價格檔的。
- 有價格來源(`prices` 或 `prices_report`)時,下面任一情況**這個持股來源不送**(其他來源照送,結束碼 2):
  - 報告裡找不到收盤價標題,或標題底下沒有收盤價表格;
  - 任何一檔持股(數量不是 0)在表格和價格檔都沒有可用的收盤(空白、不是有效數字,或對不到)。
  錯誤訊息只寫檔數和原因(收盤空白 / 不是有效數字 / 對不到),不列代號。這樣不會用空白現價蓋掉網站上一版,例行工作也會收到失敗通知。
- 完全沒有價格來源時維持原本行為:現價送 `null`,只警告。
- 漲跌、漲跌% 不送。表格裡有、但持股檔沒有的代號,不會多造一筆持股。
- `price_as_of` 用這份報告 frontmatter 的 `data_as_of`;只有日期就用當天 `13:30+08:00`。沒有 `data_as_of` 就送 `null`,不拿別的時間補。

設定鍵:`type`,`bot`,`root`,`holdings`,以及可選的 `currency`,`cost_means`(`unit` 或 `total`),`prices`,`prices_report`,`price_table`,`columns`。

## report

Frontmatter 可以有巢狀欄位(例如 `sources:` 清單)。只讀 `producer`、`generated_at`、`data_as_of`、`status`、可選的 `note`。`sources` 不會送出。

| 檔案裡的 status | 送出 | 備註 |
|---|---|---|
| ok | ok | 不另加備註 |
| draft、partial、warn | warn | `來源狀態:…` |
| error、stop | stop | 同上 |

`generated_at` 是執行時間,`data_as_of` 是資料時間。缺少 `data_as_of` 不會用 `generated_at` 補。

**不會把整篇內文當摘要。** 要摘要才加:

```json
"summary": { "section": "摘要", "max_chars": 280 }
```

只取該標題底下、下一個同級標題之前的文字,最長 1000 字(超過就截斷並警告,不加刪節號)。找不到那個標題就不送 summary,狀態仍會送。不寫 `summary` 就完全不送摘要。

`producer` 若和設定的 bot 名稱不同,就停止。

## ai_usage

本機另一支收集程式(不在這個 repo)把用量寫成 JSON。上傳腳本只負責把它併進同一份 `aiwr/v1`。路徑相對**設定檔所在的資料夾**。檔案不存在、讀不到、不是 JSON,或內容不合 `ai_usage`,會在螢幕警告並略過;**持股和 bot 狀態仍照常上傳**。若這次因此完全沒有資料可送,程式結束碼仍是 0,並印出「這次沒有可送出的資料」。

```json
{ "type": "ai_usage", "bot": "用量收集", "file": "usage/latest.json" }
```

`bot` 若和別的來源相同,用量會併進那個 bot;兩個 `ai_usage` 指到同一個 bot 會停止。`usage/` 已在 gitignore,不要把真實額度 commit 進來。範例路徑都是假的。

檔案可以是 `{ "ai_usage": [ ... ] }`、陣列、單筆物件,或 `agy usage --json` 的原始輸出。下面的數字是 **DEMO**:

```json
{
  "ai_usage": [
    {
      "service": "Antigravity",
      "used_pct": 20,
      "reset_at": "2026-12-08T13:39:46Z",
      "used_pct_5h": 0,
      "reset_at_5h": "2026-12-03T15:19:40Z",
      "source": "auto",
      "note": "DEMO",
      "as_of": "2026-12-03T18:00:00+08:00"
    },
    {
      "service": "Grok Premium",
      "used_pct": 12,
      "source": "auto",
      "note": "DEMO:只含 Grok Bot,不含完整 Premium",
      "as_of": "2026-12-03T18:00:00+08:00"
    }
  ]
}
```

`agy usage --json` 由 `lib/agyUsage.ts` 的 `parseAgyUsage` 轉成一筆 Antigravity:

- 已用 % = `(1 - remaining_fraction) × 100`,先夾在 0–100,再四捨五入到整數。
- `gemini-weekly` 是卡片主數字(週額度),`gemini-5h` 寫進 `used_pct_5h` / `reset_at_5h`。
- `reset_time` 若是 1970 或 unix epoch,代表還沒用過,**不寫**重置時間。完全沒用過(`remaining_fraction` 是 1)的桶可以沒有 `reset_time`;用過卻沒有就整份略過。
- `3p-*`(Claude and GPT models)不另開卡片;只有真的有用掉才寫進 `note`。
- 缺欄位或群組/bucket 變了,整份檔略過,不猜。
- 這種原始輸出的 `as_of` 用上傳當下的台北時間。已經是 `ai_usage` 的檔案則用檔案裡的 `as_of`,不用現在時間。

Grok Premium 的完整額度沒有公開 API。只有 Bot 用掉的部分用上面這種檔送,`source` 設 `"auto"`,`note` 寫明只含 Bot。Gemini App 的額度和 Antigravity 不是同一個池,不要把 agy 的數字填進 Gemini Pro。
