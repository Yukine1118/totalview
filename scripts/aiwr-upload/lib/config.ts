import { z } from "zod";
import { dropIssuesAfterTypeError, zodV3Messages } from "@/lib/zodV3Messages";
import { UploadError } from "./types";

/**
 * 真實持股收盤價表格的預設標題(沒寫 price_table.heading 時依序找,先找到能用的表格為準)。
 * 股市日報 2026-11-30 起改用新標題;舊標題留著,讀舊報告也對得到。
 * 「持股體檢」是盤後主報完整版的持股表標題,排最後:前兩個都沒有才用。
 * 它只有四個字,容易誤認,所以用嚴格比對(strict,見 findCloseTable)。
 */
export const DEFAULT_PRICE_HEADINGS: readonly { text: string; strict: boolean }[] = [
  { text: "持股六檔（證交所 MI_INDEX）", strict: false },
  { text: "持股六檔收盤（證交所）", strict: false },
  { text: "持股體檢", strict: true },
];

const columnsSchema = z
  .object({
    symbol: z.string().min(1).optional(),
    qty: z.string().min(1).optional(),
    avg_cost: z.string().min(1).optional(),
    last_close: z.string().min(1).optional(),
    date: z.string().min(1).optional(),
    price_date: z.string().min(1).optional(),
    cash: z.string().min(1).optional(),
    equity: z.string().min(1).optional(),
    side: z.string().min(1).optional(),
    price: z.string().min(1).optional(),
    fee: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
    executed_at: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    cost_date: z.string().min(1).optional(),
    close: z.string().min(1).optional(),
    strategy: z.string().min(1).optional(),
    entry_price: z.string().min(1).optional(),
  })
  .strict();

/** 摘要只摘某個標題底下的文字,不把整篇報告送出。 */
const summarySchema = z
  .object({
    section: z.string().trim().min(1),
    max_chars: z.number().int().positive().max(1000).default(1000),
  })
  .strict();

const reportRefSchema = z.union([
  z.string().min(1),
  z
    .object({
      file: z.string().min(1),
      summary: summarySchema.optional(),
    })
    .strict(),
]);

const strategySchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    ledger: z.string().min(1).optional(),
    positions: z.string().min(1).optional(),
    trades: z.string().min(1).optional(),
    equity: z.string().min(1).optional(),
    equity_daily: z.string().min(1).optional(),
    ohlc_dir: z.string().min(1).optional(),
  })
  .strict();

const cryptoSchema = z
  .object({
    type: z.literal("crypto_paper"),
    parent_bot: z.string().trim().min(1).max(40),
    root: z.string().min(1),
    currency: z.string().regex(/^[A-Z]{3,5}$/).default("USDT"),
    start_capital: z.number().positive().default(10_000),
    report: reportRefSchema.optional(),
    /** 多個策略共用的交易檔,用 strategy 欄篩選 */
    trades: z.string().min(1).optional(),
    equity_daily: z.string().min(1).optional(),
    ohlc_dir: z.string().min(1).optional(),
    /** 例如 {symbol}_1d.csv。必須含 {symbol},不可以含路徑。 */
    ohlc_filename: z.string().min(1).default("{symbol}_1d.csv"),
    strategy_column: z.string().min(1).default("strategy"),
    columns: columnsSchema.optional(),
    ledger_keys: z
      .object({
        as_of: z.string().min(1).optional(),
        cash: z.string().min(1).optional(),
        equity: z.string().min(1).optional(),
        positions: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    strategies: z.array(strategySchema).min(1),
  })
  .strict();

const twPaperSchema = z
  .object({
    type: z.literal("tw_paper"),
    parent_bot: z.string().trim().min(1).max(40),
    root: z.string().min(1),
    currency: z.string().regex(/^[A-Z]{3,5}$/).default("TWD"),
    start_capital: z.number().positive().default(50_000),
    report: reportRefSchema.optional(),
    /** 多個策略共用;用 strategy 欄篩選。策略自己的路徑優先。 */
    positions: z.string().min(1).optional(),
    equity: z.string().min(1).optional(),
    trades: z.string().min(1).optional(),
    strategy_column: z.string().min(1).default("strategy"),
    columns: columnsSchema.optional(),
    strategies: z.array(strategySchema).min(1),
  })
  .strict();

const twRealSchema = z
  .object({
    type: z.literal("tw_real"),
    bot: z.string().trim().min(1).max(64),
    root: z.string().min(1),
    currency: z.string().regex(/^[A-Z]{3,5}$/).default("TWD"),
    cost_means: z.enum(["unit", "total"]).default("unit"),
    holdings: z.string().min(1),
    prices: z.string().min(1).optional(),
    /** 從報告裡的 markdown 表格讀收盤價。 */
    prices_report: z.string().min(1).optional(),
    price_table: z
      .object({
        /** 不寫就依序找 DEFAULT_PRICE_HEADINGS;寫了就只找這一個。 */
        heading: z.string().trim().min(1).optional(),
        symbol: z.string().min(1).default("代號"),
        close: z.string().min(1).default("收盤"),
      })
      .strict()
      .optional(),
    columns: columnsSchema.optional(),
  })
  .strict();

const reportSchema = z
  .object({
    type: z.literal("report"),
    bot: z.string().trim().min(1).max(64).optional(),
    file: z.string().min(1),
    /** 不寫就不送摘要(不會把整篇內文送出)。 */
    summary: summarySchema.optional(),
  })
  .strict();

/** 本機收集的用量 JSON。路徑相對設定檔所在資料夾。檔案缺失或無效時略過,不讓整次上傳失敗。 */
const aiUsageSourceSchema = z
  .object({
    type: z.literal("ai_usage"),
    bot: z.string().trim().min(1).max(64),
    file: z.string().min(1),
  })
  .strict();

export type SummarySpec = z.infer<typeof summarySchema>;

function canParseUrl(value: string): boolean {
  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
}

const SOURCE_TYPES = ["crypto_paper", "tw_paper", "tw_real", "report", "ai_usage"] as const;

export const uploadConfigSchema = z
  .object({
    // v3 的 .url() 只檢查 new URL() 能不能解析、不改值;v4 部分版本會把值正規化成 href,所以自己檢查
    endpoint: z.string().refine(canParseUrl, "Invalid url"),
    watermark: z.string().min(1).optional(),
    sources: z
      .array(
        z.discriminatedUnion("type", [cryptoSchema, twPaperSchema, twRealSchema, reportSchema, aiUsageSourceSchema], {
          // v4 的 issue 不帶可用的 type 清單;沿用 v3 的 invalid_union_discriminator 訊息
          error: (issue) =>
            issue.code === "invalid_union"
              ? `Invalid discriminator value. Expected ${SOURCE_TYPES.map((t) => `'${t}'`).join(" | ")}`
              : undefined,
        }),
      )
      .min(1),
  })
  .strict();

export type UploadConfig = z.infer<typeof uploadConfigSchema>;
export type CryptoSource = z.infer<typeof cryptoSchema>;
export type TwPaperSource = z.infer<typeof twPaperSchema>;
export type TwRealSource = z.infer<typeof twRealSchema>;
export type ReportSource = z.infer<typeof reportSchema>;
export type AiUsageSource = z.infer<typeof aiUsageSourceSchema>;

const SECRET_KEY = /token|secret|password|api[_-]?key/i;

function rejectSecrets(value: unknown, path: string): void {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key)) {
      throw new UploadError(`設定檔不可以放密鑰(${path}${key})。Token 請用環境變數 AIWR_INGEST_TOKEN。`);
    }
    if (child && typeof child === "object") rejectSecrets(child, `${path}${key}.`);
  }
}

/** endpoint 必須是 https。只有本機測試可以用 http://localhost 或 127.0.0.1。 */
export function assertEndpoint(endpoint: string): void {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new UploadError("endpoint 不是網址");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol === "https:") return;
  if (url.protocol === "http:" && local) return;
  throw new UploadError("endpoint 必須是 https。只有 localhost 可以用 http");
}

export function parseConfig(raw: unknown): UploadConfig {
  rejectSecrets(raw, "");
  const parsed = uploadConfigSchema.safeParse(raw, { error: zodV3Messages });
  if (!parsed.success) {
    const msg = dropIssuesAfterTypeError(parsed.error.issues).map((issue) => `${issue.path.join(".") || "(根)"}: ${issue.message}`).join("\n");
    throw new UploadError(`設定檔格式不對:\n${msg}`);
  }
  assertEndpoint(parsed.data.endpoint);
  for (const source of parsed.data.sources) {
    if (source.type === "crypto_paper" || source.type === "tw_paper") {
      for (const strategy of source.strategies) {
        if (strategy.name.includes("/")) throw new UploadError(`策略名稱不可以含 / :${strategy.name}`);
      }
    }
    if (source.type === "crypto_paper") {
      if (!source.ohlc_filename.includes("{symbol}")) throw new UploadError("ohlc_filename 必須含 {symbol}");
      if (source.ohlc_filename.includes("/") || source.ohlc_filename.includes("\\") || source.ohlc_filename.includes("..")) {
        throw new UploadError("ohlc_filename 只能是檔名,不能含路徑");
      }
    }
  }
  return parsed.data;
}
