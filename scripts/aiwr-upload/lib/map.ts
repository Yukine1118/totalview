import { createHash } from "node:crypto";
import path from "node:path";
import { reportSchema, type Report } from "@/lib/import/schema";
import { dropIssuesAfterTypeError, zodV3Messages } from "@/lib/zodV3Messages";
import { cell, maxDrawdownPct, parseNumber, returnPct } from "./columns";
import {
  DEFAULT_PRICE_HEADINGS,
  type AiUsageSource,
  type CryptoSource,
  type ReportSource,
  type SummarySpec,
  type TwPaperSource,
  type TwRealSource,
  type UploadConfig,
} from "./config";
import { usageItemsFromFile } from "./usageFile";
import { parseCsv } from "./csv";
import { extractSection, findCloseTable, parseFrontmatter, yamlScalar, type CloseTable } from "./frontmatter";
import { maxIso, parseTime } from "./time";
import { UploadError, type ClockZone, type ColumnMap, type DateOnlyRule, type Io, type Watermark } from "./types";

/**
 * 把本機 bot 檔案編成 aiwr/v1。
 *
 * 原則:檔案裡沒有的值就送 null 或整段省略,不用現在時間,也不用起始資金充當現金或權益。
 * 成本時間(positions.as_of)和價格時間(price_as_of)分開,不會互相抄。
 * 每個模擬策略用自己的 bot 名稱 `父bot/策略`,父 bot 只放狀態、策略績效與摘要。
 */

type Draft = {
  bot: string;
  generated_at?: string;
  /** true 表示 generated_at 來自報告 frontmatter,不要被資料時間蓋掉 */
  fromReport?: boolean;
  bot_status?: Report["bot_status"];
  positions?: Report["positions"];
  trades?: Report["trades"];
  equity_snapshots?: Report["equity_snapshots"];
  strategies?: Report["strategies"];
  summary?: Report["summary"];
  ai_usage?: Report["ai_usage"];
  warnings: string[];
  hashes: string[];
};

export type BuiltUpload = {
  reports: Report[];
  warnings: string[];
  /** 這次失敗、沒有送出的來源(一個來源一則訊息)。其他來源照常送。 */
  failures: string[];
  hashesByBot: Record<string, string[]>;
};

const BUY = new Set(["buy", "b", "long", "買"]);
const SELL = new Set(["sell", "s", "short", "賣"]);

function subBot(parent: string, strategy: string): string {
  const bot = `${parent}/${strategy}`;
  if (bot.length > 64) throw new UploadError(`bot 名稱超過 64 字:${bot}`);
  return bot;
}

export function resolveInside(root: string, rel: string): string {
  const absRoot = path.resolve(root);
  const abs = path.resolve(absRoot, rel);
  if (abs !== absRoot && !abs.startsWith(absRoot + path.sep)) throw new UploadError(`路徑超出資料夾:${rel}`);
  return abs;
}

function mustRead(io: Io, abs: string, label: string): string {
  if (!io.exists(abs)) throw new UploadError(`找不到${label}:${abs}`);
  return io.read(abs);
}

/** 沒成交的取消列(如 BUY_CANCEL、SELL_CANCEL),大小寫與 - / _ 不拘 */
const CANCELLED_SIDE = /^(?:(?:buy|sell)[_-]?)?cancel(?:l?ed)?$/i;

function isCancelledSide(raw: string): boolean {
  return CANCELLED_SIDE.test(raw.trim());
}

function parseSide(raw: string): "buy" | "sell" {
  const trimmed = raw.trim();
  if (BUY.has(trimmed) || BUY.has(trimmed.toLowerCase())) return "buy";
  if (SELL.has(trimmed) || SELL.has(trimmed.toLowerCase())) return "sell";
  throw new UploadError(`看不懂的買賣方向:${raw}(只接受 buy/sell)`);
}

function tradeHash(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function checkSymbol(symbol: string): void {
  if (symbol.length > 20) throw new UploadError(`代號超過 20 字:${symbol}`);
}

function checkCurrency(fileValue: string | undefined, expected: string, label: string): void {
  if (fileValue && fileValue.toUpperCase() !== expected) {
    throw new UploadError(`${label} 的幣別是 ${fileValue},設定是 ${expected}。不會自動換算。`);
  }
}

type Snap = NonNullable<Report["equity_snapshots"]>[number];
type PosItem = NonNullable<Report["positions"]>[number]["items"][number];
type Trade = NonNullable<Report["trades"]>[number];

/** 檔案有 strategy 欄就只留這個策略;沒有該欄就整份都算(單一策略的舊檔)。 */
function filterByStrategy(rows: Record<string, string>[], strategy: string, column: string): Record<string, string>[] {
  if (rows.length === 0) return [];
  const has = Object.keys(rows[0]).some((key) => key.toLowerCase() === column.toLowerCase());
  if (!has) return rows;
  const out: Record<string, string>[] = [];
  for (const row of rows) {
    const value = cell(row, [column], column);
    if (value === undefined) throw new UploadError(`有一列的 ${column} 是空的`);
    if (value === strategy) out.push(row);
  }
  return out;
}

function readEquity(
  csv: string,
  account: "paper" | "real",
  market: "TW" | "CRYPTO",
  currency: string,
  dateOnly: DateOnlyRule,
  zone: ClockZone,
  columns?: ColumnMap,
  strategy?: { name: string; column: string },
): Snap[] {
  const snaps: Snap[] = [];
  const rows = strategy ? filterByStrategy(parseCsv(csv), strategy.name, strategy.column) : parseCsv(csv);
  for (const row of rows) {
    const dateRaw = cell(row, ["date", "as_of", "time", "timestamp"], columns?.date);
    const eqRaw = cell(row, ["equity", "equity_value", "total"], columns?.equity);
    if (!dateRaw || eqRaw === undefined) throw new UploadError("資產列缺少 date 或 equity");
    checkCurrency(cell(row, ["currency"]), currency, "資產");
    const cashRaw = cell(row, ["cash", "quote_cash"], columns?.cash);
    const cash = cashRaw === undefined ? undefined : parseNumber(cashRaw, "cash");
    snaps.push({
      account,
      market,
      currency,
      equity: parseNumber(eqRaw, "equity"),
      ...(cash !== undefined ? { cash } : {}),
      as_of: parseTime(dateRaw, dateOnly, zone),
    });
  }
  snaps.sort((a, b) => Date.parse(a.as_of) - Date.parse(b.as_of));
  return snaps;
}

function trimSnaps(snaps: Snap[], bot: string, warnings: string[]): Snap[] {
  if (snaps.length <= 500) return snaps;
  warnings.push(`${bot} 資產快照超過 500 筆,只送最近 500 筆`);
  return snaps.slice(-500);
}

function readJsonObject(text: string, label: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UploadError(`${label} 不是合法 JSON`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new UploadError(`${label} 必須是 JSON 物件`);
  return value as Record<string, unknown>;
}

function pickField(obj: Record<string, unknown>, keys: string[]): unknown {
  const lower = new Map(Object.keys(obj).map((key) => [key.toLowerCase(), key]));
  for (const key of keys) {
    const real = lower.get(key.toLowerCase());
    if (real === undefined) continue;
    const value = obj[real];
    if (value === undefined || value === null || value === "") continue;
    return value;
  }
  return undefined;
}

function asNumber(value: unknown, label: string): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new UploadError(`${label} 不是有限數字`);
    return value;
  }
  if (typeof value === "string") return parseNumber(value, label);
  throw new UploadError(`${label} 不是數字`);
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new UploadError(`${label} 必須是文字`);
  return value.trim();
}

function strategyItem(
  name: string,
  market: string,
  equity: number | null,
  series: number[],
  tradeCount: number | null,
  startCapital: number,
): NonNullable<Report["strategies"]>["items"][number] {
  const curve = series.slice(-400);
  return {
    name,
    market,
    return_pct: returnPct(equity, startCapital),
    max_drawdown_pct: maxDrawdownPct(series),
    trades: tradeCount,
    oos_return_pct: null,
    ...(curve.length > 0 ? { curve } : {}),
  };
}

function mapTrades(opts: {
  csv: string;
  bot: string;
  account: "paper" | "real";
  market: "TW" | "CRYPTO";
  currency: string;
  dateOnly: DateOnlyRule;
  zone: ClockZone;
  columns?: ColumnMap;
  sent: Set<string>;
  strategy?: { name: string; column: string };
}): { trades: Trade[]; hashes: string[]; count: number; times: string[] } {
  const rows = opts.strategy ? filterByStrategy(parseCsv(opts.csv), opts.strategy.name, opts.strategy.column) : parseCsv(opts.csv);
  const trades: Trade[] = [];
  const hashes: string[] = [];
  const times: string[] = [];
  // 策略績效的交易數:已成交列(含水位已送過的)。取消列用同一個 isCancelledSide,不算。
  let count = 0;
  for (const row of rows) {
    const executedRaw = cell(row, ["executed_at", "time", "timestamp", "date"], opts.columns?.executed_at);
    const symbol = cell(row, ["symbol", "code", "pair", "ticker", "代號"], opts.columns?.symbol);
    const sideRaw = cell(row, ["side", "direction"], opts.columns?.side);
    const qtyRaw = cell(row, ["qty", "quantity", "size", "shares", "股數"], opts.columns?.qty);
    const priceRaw = cell(row, ["price", "fill_price"], opts.columns?.price);
    if (sideRaw && isCancelledSide(sideRaw)) continue;
    count += 1;
    if (!executedRaw || !symbol || !sideRaw || qtyRaw === undefined || priceRaw === undefined) {
      throw new UploadError(`${opts.bot} 有一列交易缺少時間、代號、方向、數量或價格`);
    }
    checkSymbol(symbol);
    checkCurrency(cell(row, ["currency"]), opts.currency, symbol);
    const side = parseSide(sideRaw);
    const qty = parseNumber(qtyRaw, "qty");
    const price = parseNumber(priceRaw, "price");
    if (qty < 0 || price < 0) throw new UploadError(`${opts.bot} ${symbol} 的數量或價格是負的`);
    const executed_at = parseTime(executedRaw, opts.dateOnly, opts.zone);
    times.push(executed_at);
    const feeRaw = cell(row, ["fee", "commission"], opts.columns?.fee);
    const fee = feeRaw === undefined ? undefined : parseNumber(feeRaw, "fee");
    const note = cell(row, ["note", "reason"], opts.columns?.note);
    const hash = tradeHash([opts.bot, symbol, side, qty, price, fee ?? null, executed_at, opts.currency, note ?? null]);
    if (opts.sent.has(hash)) continue;
    hashes.push(hash);
    trades.push({
      account: opts.account,
      market: opts.market,
      symbol,
      side,
      qty,
      price,
      ...(fee !== undefined ? { fee } : {}),
      currency: opts.currency,
      executed_at,
      ...(note ? { note } : {}),
    });
  }
  trades.sort((a, b) => Date.parse(a.executed_at) - Date.parse(b.executed_at) || a.symbol.localeCompare(b.symbol));
  if (trades.length > 500) throw new UploadError(`${opts.bot} 這次要送的新交易超過 500 筆。請先分批,或確認水位檔。`);
  return { trades, hashes, count, times };
}

function ohlcNames(symbol: string, pattern: string): string[] {
  const safe = symbol.includes("/") || symbol.includes("\\") ? symbol.replace(/[\\/]/g, "") : symbol;
  if (!safe || safe.includes("..")) throw new UploadError(`代號不能拿來當檔名:${symbol}`);
  const name = pattern.replaceAll("{symbol}", safe);
  if (!name || name.includes("..") || name.includes("/") || name.includes("\\")) {
    throw new UploadError(`ohlc 檔名樣式不合法:${pattern}`);
  }
  return [name];
}

function latestClose(
  csv: string,
  columns: ColumnMap | undefined,
  dateOnly: DateOnlyRule,
  zone: ClockZone,
): { close: number; asOf: string } | null {
  let best: { close: number; asOf: string; t: number } | null = null;
  for (const row of parseCsv(csv)) {
    const closeRaw = cell(row, ["close", "c", "last_close", "last"], columns?.close ?? columns?.last_close);
    const dateRaw = cell(row, ["date", "timestamp", "time", "datetime"], columns?.date);
    if (closeRaw === undefined) continue;
    const close = parseNumber(closeRaw, "close");
    const asOf = dateRaw ? parseTime(dateRaw, dateOnly, zone) : null;
    if (!asOf) continue;
    const t = Date.parse(asOf);
    if (!best || t >= best.t) best = { close, asOf, t };
  }
  return best ? { close: best.close, asOf: best.asOf } : null;
}

function findOhlc(
  io: Io,
  dir: string,
  symbol: string,
  pattern: string,
  columns: ColumnMap | undefined,
  dateOnly: DateOnlyRule,
  zone: ClockZone,
): { close: number; asOf: string } | null {
  const hits = ohlcNames(symbol, pattern)
    .map((name) => path.join(dir, name))
    .filter((file) => io.exists(file));
  if (hits.length > 1) throw new UploadError(`${symbol} 對到超過一個 OHLC 檔`);
  if (hits.length === 0) return null;
  const bar = latestClose(io.read(hits[0]), columns, dateOnly, zone);
  if (!bar) throw new UploadError(`${symbol} 的 OHLC 檔沒有可用的日期與收盤價`);
  return bar;
}

const STATUS_MAP: Record<string, "ok" | "warn" | "stop"> = {
  ok: "ok",
  warn: "warn",
  stop: "stop",
  draft: "warn",
  partial: "warn",
  error: "stop",
};

/** 報告 frontmatter 的 status → aiwr 的 ok/warn/stop。對不到就報錯,不猜成 ok。 */
export function mapReportStatus(raw: string): { status: "ok" | "warn" | "stop"; note?: string } {
  const key = raw.trim().toLowerCase();
  const status = STATUS_MAP[key];
  if (!status) throw new UploadError(`報告 status 只能是 ok、draft、partial、error(收到 ${raw})`);
  if (key === "ok") return { status };
  return { status, note: `來源狀態:${key}` };
}

export { parseFrontmatter };

function resolveReport(report: string | { file: string; summary?: SummarySpec } | undefined): { file: string; summary?: SummarySpec } | undefined {
  if (!report) return undefined;
  if (typeof report === "string") return { file: report };
  return report;
}

/** 報告只產生 bot_status,以及設定指定的一小段摘要。不會把整篇內文送出。 */
export function mapReportMarkdown(md: string, botFromConfig?: string, summary?: SummarySpec): Draft {
  const { data, body } = parseFrontmatter(md);
  const producer = yamlScalar(data, "producer");
  const bot = botFromConfig || producer;
  if (!bot) throw new UploadError("報告沒有 producer,設定裡也沒有 bot 名稱");
  if (botFromConfig && producer && producer !== botFromConfig) {
    throw new UploadError(`報告 producer 是「${producer}」,設定的 bot 是「${botFromConfig}」`);
  }
  const generatedRaw = yamlScalar(data, "generated_at");
  const dataAsOfRaw = yamlScalar(data, "data_as_of");
  const statusRaw = yamlScalar(data, "status");
  if (!generatedRaw) throw new UploadError(`${bot} 的報告缺少 generated_at`);
  if (!dataAsOfRaw) throw new UploadError(`${bot} 的報告缺少 data_as_of(不會拿 generated_at 來補)`);
  if (!statusRaw) throw new UploadError(`${bot} 的報告缺少 status`);
  const generated_at = parseTime(generatedRaw, "tw_close", "Asia/Taipei");
  const as_of = parseTime(dataAsOfRaw, "tw_close", "Asia/Taipei");
  const mapped = mapReportStatus(statusRaw);
  const extra = yamlScalar(data, "note");
  const note = [mapped.note, extra].filter(Boolean).join(";");
  if (note.length > 300) throw new UploadError(`${bot} 的狀態備註超過 300 字`);
  const warnings: string[] = [];
  let summaryBlock: Report["summary"] | undefined;
  if (summary) {
    const section = extractSection(body, summary.section);
    if (section === null) warnings.push(`${bot} 找不到摘要小節「${summary.section}」,不送 summary`);
    else if (section) {
      const max = Math.min(summary.max_chars, 1000);
      const text = section.length > max ? section.slice(0, max) : section;
      if (section.length > max) warnings.push(`${bot} 摘要超過 ${max} 字,已截成前 ${max} 字`);
      summaryBlock = { text, as_of };
    }
  }
  return {
    bot,
    generated_at,
    fromReport: true,
    bot_status: {
      status: mapped.status,
      last_run_at: generated_at,
      as_of,
      ...(note ? { note } : {}),
    },
    ...(summaryBlock ? { summary: summaryBlock } : {}),
    warnings,
    hashes: [],
  };
}

function ledgerPrice(
  pos: Record<string, unknown>,
  dateOnly: DateOnlyRule,
  zone: ClockZone,
): { price: number; asOf: string | null } | null {
  const raw = pickField(pos, ["last_price", "mark", "mark_price", "price"]);
  if (raw === undefined) return null;
  const timeRaw = pickField(pos, ["price_as_of", "price_time", "mark_time"]);
  const asOf = typeof timeRaw === "string" && timeRaw.trim() ? parseTime(timeRaw, dateOnly, zone) : null;
  return { price: asNumber(raw, "last_price"), asOf };
}

function mapCrypto(source: CryptoSource, configDir: string, io: Io, wm: Watermark): Draft[] {
  const root = path.resolve(configDir, source.root);
  const drafts: Draft[] = [];
  const items: NonNullable<Report["strategies"]>["items"] = [];
  const metricTimes: string[] = [];
  const warnings: string[] = [];

  for (const strategy of source.strategies) {
    if (!strategy.ledger) throw new UploadError(`${strategy.name} 缺少 ledger`);
    const bot = subBot(source.parent_bot, strategy.name);
    const ledger = readJsonObject(mustRead(io, resolveInside(root, strategy.ledger), "帳本"), bot);
    const keys = source.ledger_keys;
    const asOfRaw = pickField(ledger, [keys?.as_of, "last_processed_date", "as_of", "updated_at", "timestamp", "time"].filter(Boolean) as string[]);
    if (typeof asOfRaw !== "string") throw new UploadError(`${bot} 帳本缺少 last_processed_date 或 as_of`);
    const asOf = parseTime(asOfRaw, "utc_midnight", "UTC");
    const positionsKey = keys?.positions ?? "positions";
    const rawPositions = pickField(ledger, [positionsKey, "positions", "holdings", "open_positions"]);
    const positionEntries = ledgerPositionEntries(rawPositions, bot);

    const ohlcRel = strategy.ohlc_dir ?? source.ohlc_dir;
    const ohlcDir = ohlcRel ? resolveInside(root, ohlcRel) : undefined;
    const posItems: PosItem[] = [];
    for (const { symbol, pos } of positionEntries) {
      checkSymbol(symbol);
      const qty = asNumber(pickField(pos, ["qty", "quantity", "size"]) ?? undefined, "qty");
      const avg = asNumber(pickField(pos, ["avg_price", "avg_cost", "avg_entry", "entry_price", "average_price"]) ?? undefined, "avg_price");
      if (qty < 0 || avg < 0) throw new UploadError(`${bot} ${symbol} 的數量或成本是負的`);
      if (qty === 0) {
        warnings.push(`${bot} ${symbol} 數量是 0,略過這筆`);
        continue;
      }
      const fileCcy = pickField(pos, ["currency"]);
      if (typeof fileCcy === "string") checkCurrency(fileCcy, source.currency, symbol);
      let last_price: number | null = null;
      let price_as_of: string | null = null;
      const bar = ohlcDir ? findOhlc(io, ohlcDir, symbol, source.ohlc_filename, source.columns, "utc_midnight", "UTC") : null;
      if (bar) {
        last_price = bar.close;
        price_as_of = bar.asOf;
      } else {
        const marked = ledgerPrice(pos, "utc_midnight", "UTC");
        if (marked) {
          last_price = marked.price;
          price_as_of = marked.asOf;
          if (!marked.asOf) warnings.push(`${bot} ${symbol} 帳本有價格但沒有價格時間,price_as_of 送 null`);
        } else warnings.push(`${bot} ${symbol} 沒有 OHLC 也沒有帳本價格,現價送 null`);
      }
      const nameRaw = pickField(pos, ["name"]);
      const name = typeof nameRaw === "string" ? nameRaw.trim() : "";
      if (name.length > 40) throw new UploadError(`${bot} ${symbol} 的名稱超過 40 字`);
      posItems.push({
        market: "CRYPTO",
        symbol,
        ...(name ? { name } : {}),
        qty,
        avg_cost: avg,
        last_price,
        currency: source.currency,
        price_as_of,
      });
    }
    posItems.sort((a, b) => a.symbol.localeCompare(b.symbol));

    const equityRel = strategy.equity_daily ?? source.equity_daily;
    let snaps: Snap[] = [];
    if (equityRel) {
      snaps = readEquity(
        mustRead(io, resolveInside(root, equityRel), "權益"),
        "paper",
        "CRYPTO",
        source.currency,
        "utc_midnight",
        "UTC",
        source.columns,
        { name: strategy.name, column: source.strategy_column },
      );
    }
    snaps = trimSnaps(snaps, bot, warnings);
    const cashRaw = pickField(ledger, [keys?.cash, "cash", "quote_cash", "quote_balance"].filter(Boolean) as string[]);
    const ledgerCash = cashRaw === undefined ? undefined : asNumber(cashRaw, "cash");
    if (snaps.length > 0 && ledgerCash !== undefined) {
      snaps = snaps.map((snap) => (Date.parse(snap.as_of) === Date.parse(asOf) && snap.cash === undefined ? { ...snap, cash: ledgerCash } : snap));
    }
    if (snaps.length === 0) {
      const eqRaw = pickField(ledger, [keys?.equity, "equity", "equity_value", "total_equity"].filter(Boolean) as string[]);
      if (eqRaw !== undefined) {
        snaps = [
          {
            account: "paper",
            market: "CRYPTO",
            currency: source.currency,
            equity: asNumber(eqRaw, "equity"),
            ...(ledgerCash !== undefined ? { cash: ledgerCash } : {}),
            as_of: asOf,
          },
        ];
      }
    } else {
      const eqRaw = pickField(ledger, [keys?.equity, "equity"].filter(Boolean) as string[]);
      if (typeof eqRaw === "number" && eqRaw !== snaps[snaps.length - 1].equity) {
        warnings.push(`${bot} 帳本 equity 和權益 CSV 最後一列不同,以 CSV 為準`);
      }
    }

    const sent = new Set(wm.sent[bot] ?? []);
    const tradesRel = strategy.trades ?? source.trades;
    const tradeResult = tradesRel
      ? mapTrades({
          csv: mustRead(io, resolveInside(root, tradesRel), "交易"),
          bot,
          account: "paper",
          market: "CRYPTO",
          currency: source.currency,
          dateOnly: "utc_midnight",
          zone: "UTC",
          columns: source.columns,
          sent,
          strategy: { name: strategy.name, column: source.strategy_column },
        })
      : { trades: [], hashes: [], count: null as number | null, times: [] as string[] };

    const series = snaps.map((snap) => snap.equity);
    items.push(
      strategyItem(
        strategy.name,
        "CRYPTO",
        snaps.length ? snaps[snaps.length - 1].equity : null,
        series,
        tradesRel ? tradeResult.count : null,
        source.start_capital,
      ),
    );
    metricTimes.push(asOf, ...snaps.map((snap) => snap.as_of));

    const times = [asOf, ...posItems.flatMap((item) => (item.price_as_of ? [item.price_as_of] : [])), ...snaps.map((s) => s.as_of), ...tradeResult.times];
    drafts.push({
      bot,
      generated_at: maxIso(times),
      positions: [{ account: "paper", as_of: asOf, items: posItems }],
      ...(snaps.length ? { equity_snapshots: snaps } : {}),
      ...(tradeResult.trades.length ? { trades: tradeResult.trades } : {}),
      warnings: [...warnings],
      hashes: tradeResult.hashes,
    });
    warnings.length = 0;
  }

  drafts.push({
    bot: source.parent_bot,
    generated_at: maxIso(metricTimes),
    strategies: { as_of: maxIso(metricTimes), items: items.sort((a, b) => a.name.localeCompare(b.name)) },
    warnings: [],
    hashes: [],
  });

  const report = resolveReport(source.report);
  if (report) drafts.push(mapReportMarkdown(mustRead(io, resolveInside(root, report.file), "報告"), source.parent_bot, report.summary));
  return drafts;
}

function ledgerPositionEntries(raw: unknown, bot: string): { symbol: string; pos: Record<string, unknown> }[] {
  if (raw === undefined) throw new UploadError(`${bot} 帳本缺少 positions(空倉請寫 {} 或 [])`);
  if (Array.isArray(raw)) {
    return raw.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new UploadError(`${bot} 的持倉必須是物件`);
      const pos = entry as Record<string, unknown>;
      const symbol = asString(pickField(pos, ["symbol", "pair", "ticker"]) ?? "", "symbol");
      return { symbol, pos };
    });
  }
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([key]) => !key.startsWith("_"))
      .map(([symbol, entry]) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new UploadError(`${bot} ${symbol} 的持倉必須是物件`);
        return { symbol, pos: entry as Record<string, unknown> };
      });
  }
  throw new UploadError(`${bot} 帳本的 positions 必須是以代號為鍵的物件,或陣列`);
}

function mapTwPaper(source: TwPaperSource, configDir: string, io: Io, wm: Watermark): Draft[] {
  const root = path.resolve(configDir, source.root);
  const drafts: Draft[] = [];
  const items: NonNullable<Report["strategies"]>["items"] = [];
  const metricTimes: string[] = [];

  const parentWarnings: string[] = [];
  for (const strategy of source.strategies) {
    const positionsRel = strategy.positions ?? source.positions;
    if (!positionsRel) throw new UploadError(`${strategy.name} 缺少 positions`);
    const bot = subBot(source.parent_bot, strategy.name);
    const warnings: string[] = [];
    const allRows = parseCsv(mustRead(io, resolveInside(root, positionsRel), "持股"));
    const rows = filterByStrategy(allRows, strategy.name, source.strategy_column);
    const equityRel = strategy.equity ?? source.equity;
    let snaps: Snap[] = [];
    let bookDay: string | null = null;
    if (equityRel) {
      const equityCsv = mustRead(io, resolveInside(root, equityRel), "權益");
      snaps = trimSnaps(
        readEquity(equityCsv, "paper", "TW", source.currency, "tw_close", "Asia/Taipei", source.columns, {
          name: strategy.name,
          column: source.strategy_column,
        }),
        bot,
        warnings,
      );
      bookDay = snaps.length ? snaps[snaps.length - 1].as_of : null;
      if (!bookDay) {
        const anyDay = readEquity(equityCsv, "paper", "TW", source.currency, "tw_close", "Asia/Taipei", source.columns);
        if (anyDay.length) {
          bookDay = anyDay[anyDay.length - 1].as_of;
          warnings.push(`${bot} 自己沒有權益列,快照日用 equity.csv 裡最新的日期`);
        }
      }
    }
    const rowDates = rows
      .map((row) => cell(row, ["as_of", "date", "snapshot_date"], source.columns?.date))
      .filter((value): value is string => Boolean(value));
    if (!bookDay && rowDates.length) bookDay = maxIso(rowDates.map((value) => parseTime(value, "tw_close", "Asia/Taipei")));

    const posItems: PosItem[] = [];
    for (const row of rows) {
      const symbol = cell(row, ["symbol", "code", "ticker", "代號"], source.columns?.symbol);
      const qtyRaw = cell(row, ["qty", "quantity", "shares", "股數"], source.columns?.qty);
      if (!symbol || qtyRaw === undefined) throw new UploadError(`${bot} 持股列缺少代號或數量`);
      checkSymbol(symbol);
      const qty = parseNumber(qtyRaw, "qty");
      if (qty < 0) throw new UploadError(`${bot} ${symbol} 的數量是負的`);
      if (qty === 0) {
        warnings.push(`${bot} ${symbol} 數量是 0,略過`);
        continue;
      }
      const entryRaw = cell(row, ["entry_price"], source.columns?.entry_price);
      const avg = entryRaw !== undefined ? parseNumber(entryRaw, "entry_price") : averageCost(row, qty, symbol, "unit", source.columns);
      if (avg < 0) throw new UploadError(`${bot} ${symbol} 的成本是負的`);
      const closeRaw = cell(row, ["last_close", "close", "last_price"], source.columns?.last_close);
      const priceDateRaw = cell(row, ["price_as_of", "price_date", "close_date"], source.columns?.price_date);
      const last_price = closeRaw === undefined ? null : parseNumber(closeRaw, "last_close");
      const price_as_of = priceDateRaw ? parseTime(priceDateRaw, "tw_close", "Asia/Taipei") : last_price !== null ? bookDay : null;
      if (last_price !== null && price_as_of === null) warnings.push(`${bot} ${symbol} 有現價但沒有交易日,price_as_of 送 null`);
      const name = cell(row, ["name", "名稱"], source.columns?.name);
      if (name && name.length > 40) throw new UploadError(`${bot} ${symbol} 的名稱超過 40 字`);
      posItems.push({
        market: "TW",
        symbol,
        ...(name ? { name } : {}),
        qty,
        avg_cost: avg,
        last_price,
        currency: source.currency,
        price_as_of,
      });
    }
    posItems.sort((a, b) => a.symbol.localeCompare(b.symbol));

    const sent = new Set(wm.sent[bot] ?? []);
    const tradesRel = strategy.trades ?? source.trades;
    const tradeResult = tradesRel
      ? mapTrades({
          csv: mustRead(io, resolveInside(root, tradesRel), "交易"),
          bot,
          account: "paper",
          market: "TW",
          currency: source.currency,
          dateOnly: "tw_close",
          zone: "Asia/Taipei",
          columns: source.columns,
          sent,
          strategy: { name: strategy.name, column: source.strategy_column },
        })
      : { trades: [] as Trade[], hashes: [] as string[], count: null as number | null, times: [] as string[] };

    const asOf = bookDay;
    if (!asOf && posItems.length === 0) {
      parentWarnings.push(`${bot} 沒有持股也沒有可當交易日的日期,這次不送持股快照`);
      if (snaps.length || tradeResult.trades.length) {
        const times = [...snaps.map((snap) => snap.as_of), ...tradeResult.times];
        drafts.push({
          bot,
          generated_at: maxIso(times),
          ...(snaps.length ? { equity_snapshots: snaps } : {}),
          ...(tradeResult.trades.length ? { trades: tradeResult.trades } : {}),
          warnings,
          hashes: tradeResult.hashes,
        });
      } else parentWarnings.push(...warnings);
    } else {
      if (!asOf) throw new UploadError(`${bot} 有持股但找不到交易日(equity.csv 的 date,或持股列的 date)`);
      const series = snaps.map((snap) => snap.equity);
      items.push(strategyItem(strategy.name, "TW", snaps.length ? snaps[snaps.length - 1].equity : null, series, tradesRel ? tradeResult.count : null, source.start_capital));
      metricTimes.push(asOf, ...snaps.map((snap) => snap.as_of));
      const times = [asOf, ...posItems.flatMap((item) => (item.price_as_of ? [item.price_as_of] : [])), ...snaps.map((s) => s.as_of), ...tradeResult.times];
      drafts.push({
        bot,
        generated_at: maxIso(times),
        positions: [{ account: "paper", as_of: asOf, items: posItems }],
        ...(snaps.length ? { equity_snapshots: snaps } : {}),
        ...(tradeResult.trades.length ? { trades: tradeResult.trades } : {}),
        warnings,
        hashes: tradeResult.hashes,
      });
    }
  }

  drafts.push({
    bot: source.parent_bot,
    generated_at: maxIso(metricTimes),
    strategies: { as_of: maxIso(metricTimes), items: items.sort((a, b) => a.name.localeCompare(b.name)) },
    warnings: parentWarnings,
    hashes: [],
  });
  const report = resolveReport(source.report);
  if (report) drafts.push(mapReportMarkdown(mustRead(io, resolveInside(root, report.file), "報告"), source.parent_bot, report.summary));
  return drafts;
}

function averageCost(
  row: Record<string, string>,
  qty: number,
  symbol: string,
  costMeans: "unit" | "total",
  columns?: ColumnMap,
): number {
  // 有指定欄名時,那個欄就是成本數字,再照 cost_means 解讀(unit 單價 / total 總成本)。
  if (columns?.avg_cost) {
    const raw = cell(row, [columns.avg_cost], columns.avg_cost);
    if (raw === undefined) throw new UploadError(`${symbol} 缺少成本欄 ${columns.avg_cost}`);
    const cost = parseNumber(raw, "cost");
    if (costMeans === "total") {
      if (!(qty > 0)) throw new UploadError(`${symbol} 數量是 0,無法把總成本換算成單價`);
      return cost / qty;
    }
    return cost;
  }
  const unitRaw = cell(row, ["avg_cost", "unit_cost", "cost_price"]);
  if (unitRaw !== undefined) return parseNumber(unitRaw, "avg_cost");
  const costRaw = cell(row, ["cost", "成本"]);
  if (costRaw === undefined) throw new UploadError(`${symbol} 缺少成本`);
  const cost = parseNumber(costRaw, "cost");
  if (costMeans === "total") {
    if (!(qty > 0)) throw new UploadError(`${symbol} 數量是 0,無法把總成本換算成單價`);
    return cost / qty;
  }
  return cost;
}

/** 報告表格的收盤 → 正數;不是數字或 <= 0 回 null(不丟錯,錯誤訊息才不會帶出代號)。 */
function closeNumber(raw: string): number | null {
  try {
    const n = parseNumber(raw, "收盤");
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

function mapTwReal(source: TwRealSource, configDir: string, io: Io): Draft[] {
  const root = path.resolve(configDir, source.root);
  const warnings: string[] = [];
  const rows = parseCsv(mustRead(io, resolveInside(root, source.holdings), "持股"));
  if (rows.length === 0) throw new UploadError(`${source.bot} 持股檔沒有資料列`);
  const prices = new Map<string, { close: number; asOf: string | null }>();
  /** 報告表格裡有代號、但收盤空白或不是有效數字的代號(只用來分辨失敗原因)。 */
  const badClose = new Map<string, "blank" | "invalid">();
  if (source.prices) {
    for (const row of parseCsv(mustRead(io, resolveInside(root, source.prices), "收盤價"))) {
    const symbol = cell(row, ["symbol", "code", "ticker", "代號"], source.columns?.symbol);
    const closeRaw = cell(row, ["close", "last_close", "price", "收盤"], source.columns?.close ?? source.columns?.last_close);
      if (!symbol || closeRaw === undefined) throw new UploadError("價格檔有一列缺少代號或收盤價");
      const dateRaw = cell(row, ["date", "price_date", "as_of"], source.columns?.price_date);
      const asOf = dateRaw ? parseTime(dateRaw, "tw_close", "Asia/Taipei") : null;
      if (!dateRaw) warnings.push(`${symbol} 的收盤價沒有日期,price_as_of 送 null`);
      const prev = prices.get(symbol);
      if (!prev || (asOf && (!prev.asOf || Date.parse(asOf) >= Date.parse(prev.asOf)))) {
        prices.set(symbol, { close: parseNumber(closeRaw, "close"), asOf });
      }
    }
  }
  if (source.prices_report) {
    const md = mustRead(io, resolveInside(root, source.prices_report), "收盤價報告");
    const { data } = parseFrontmatter(md);
    const dataAsOf = yamlScalar(data, "data_as_of");
    const priceTime = dataAsOf ? parseTime(dataAsOf, "tw_close", "Asia/Taipei") : null;
    if (!priceTime) warnings.push(`${source.bot} 的收盤價報告沒有 data_as_of,price_as_of 送 null`);
    // 設定檔有寫標題就只找那一個;沒寫才依序試預設的新、舊標題。
    const headings = source.price_table?.heading ? [{ text: source.price_table.heading, strict: false }] : DEFAULT_PRICE_HEADINGS;
    const symbolHeader = source.price_table?.symbol ?? "代號";
    const closeHeader = source.price_table?.close ?? "收盤";
    let table: CloseTable | null = null;
    // 某個標題底下的表格欄位不對時先記著,其他標題都試完還是沒有能用的表格才丟。
    let headerError: UploadError | null = null;
    for (const { text, strict } of headings) {
      try {
        table = findCloseTable(md, text, symbolHeader, closeHeader, { strict });
      } catch (e) {
        if (!(e instanceof UploadError)) throw e;
        headerError ??= e;
      }
      if (table) break;
    }
    if (!table && headerError) throw headerError;
    if (!table) {
      throw new UploadError(
        `${source.bot} 的收盤價報告找不到標題「${headings.map((h) => h.text).join("」或「")}」底下的收盤價表格。這個來源沒有送出;請確認報告標題或設定檔 price_table.heading`,
      );
    }
    for (const symbol of table.blank) badClose.set(symbol, "blank");
    for (const row of table.rows) {
      // N/A、暫停交易這類文字或 <= 0 的收盤不在這裡丟錯(錯誤訊息會帶出代號,也會擋掉價格檔補值);
      // 先記下來,最後只有真的持有、又沒有其他價格的才算失敗。
      const close = closeNumber(row.close);
      if (close === null) {
        badClose.set(row.symbol, "invalid");
        continue;
      }
      prices.set(row.symbol, { close, asOf: priceTime });
    }
  }
  const hasPriceSource = Boolean(source.prices || source.prices_report);
  if (!hasPriceSource) warnings.push(`${source.bot} 沒有價格來源,現價全部送 null`);

  const posItems: PosItem[] = [];
  const missing: ("blank" | "invalid" | "unmatched")[] = [];
  const costTimes: string[] = [];
  let mixed = false;
  for (const row of rows) {
    const symbol = cell(row, ["symbol", "code", "ticker", "代號"], source.columns?.symbol);
    const qtyRaw = cell(row, ["qty", "quantity", "shares", "股數"], source.columns?.qty);
    const dateRaw = cell(row, ["as_of", "cost_date", "cost_as_of", "opened_at", "date"], source.columns?.cost_date ?? source.columns?.date);
    if (!symbol || !dateRaw) throw new UploadError(`${source.bot} 持股列缺少代號或成本日期`);
    if (qtyRaw === undefined) {
      throw new UploadError(`${source.bot} 缺少數量欄位(qty / shares / 股數)。不會假設股數。檔頭有:${Object.keys(row).join("、")}`);
    }
    checkSymbol(symbol);
    const qty = parseNumber(qtyRaw, "qty");
    if (qty < 0) throw new UploadError(`${symbol} 的數量是負的`);
    const avg = averageCost(row, qty, symbol, source.cost_means, source.columns);
    if (avg < 0) throw new UploadError(`${symbol} 的成本是負的`);
    const costAsOf = parseTime(dateRaw, "tw_close", "Asia/Taipei");
    if (costTimes.length > 0 && costAsOf !== costTimes[0]) mixed = true;
    costTimes.push(costAsOf);
    if (qty === 0) {
      warnings.push(`${symbol} 數量是 0,略過`);
      continue;
    }
    const quote = prices.get(symbol);
    if (hasPriceSource && !quote) missing.push(badClose.get(symbol) ?? "unmatched");
    const name = cell(row, ["name", "名稱"], source.columns?.name);
    posItems.push({
      market: "TW",
      symbol,
      ...(name ? { name } : {}),
      qty,
      avg_cost: avg,
      last_price: quote ? quote.close : null,
      currency: source.currency,
      price_as_of: quote?.asOf ?? null,
    });
  }
  if (missing.length > 0) {
    // 有價格來源卻有持股沒有現價:這個來源整個不送,不要用 null 蓋掉網站上一版的現價。其他來源不受影響(見 buildReports)。
    // 訊息只寫檔數和原因,不列代號,避免例行通知把持股內容帶出去。
    const labels = { blank: "收盤是空白", invalid: "收盤不是有效數字", unmatched: "對不到收盤價" } as const;
    const reasons = (Object.keys(labels) as (keyof typeof labels)[]).flatMap((reason) => {
      const n = missing.filter((r) => r === reason).length;
      return n ? [`${n} 檔${labels[reason]}`] : [];
    });
    throw new UploadError(`${source.bot} 有 ${missing.length} 檔持股沒有現價(${reasons.join("、")})。這個來源沒有送出;請確認收盤價來源`);
  }
  if (mixed) warnings.push(`${source.bot} 各筆成本日期不同,持股 as_of 用最晚的一筆;價格時間仍用價格檔`);
  posItems.sort((a, b) => a.symbol.localeCompare(b.symbol));
  const asOf = maxIso(costTimes);
  const priceTimes = posItems.flatMap((item) => (item.price_as_of ? [item.price_as_of] : []));
  return [
    {
      bot: source.bot,
      generated_at: maxIso([asOf, ...priceTimes]),
      positions: [{ account: "real", as_of: asOf, items: posItems }],
      warnings,
      hashes: [],
    },
  ];
}

function mapReportSource(source: ReportSource, configDir: string, io: Io): Draft[] {
  const file = path.resolve(configDir, source.file);
  return [mapReportMarkdown(mustRead(io, file, "報告"), source.bot, source.summary)];
}

/**
 * 用量檔缺失或內容不合法則只警告、不產生 draft。
 * 呼叫端仍會送出其他來源(持股、狀態)。
 */
function mapAiUsage(source: AiUsageSource, configDir: string, io: Io, now: Date): { draft?: Draft; warnings: string[] } {
  const abs = path.resolve(configDir, source.file);
  if (!io.exists(abs)) return { warnings: [`找不到 AI 用量檔,略過:${abs}`] };
  let text: string;
  try {
    text = io.read(abs);
  } catch {
    return { warnings: [`AI 用量檔讀不到,略過:${abs}`] };
  }
  const parsed = usageItemsFromFile(text, now);
  if (!parsed.ok) return { warnings: [`AI 用量檔略過:${abs}(${parsed.error})`] };
  return {
    warnings: [],
    draft: {
      bot: source.bot,
      generated_at: maxIso(parsed.items.map((item) => item.as_of)),
      ai_usage: parsed.items,
      warnings: [],
      hashes: [],
    },
  };
}

function mergeDrafts(list: Draft[]): Draft {
  const bot = list[0].bot;
  const out: Draft = { bot, warnings: [], hashes: [] };
  const reportTimes = list.filter((d) => d.fromReport && d.generated_at).map((d) => d.generated_at!);
  const dataTimes = list.filter((d) => !d.fromReport && d.generated_at).map((d) => d.generated_at!);
  out.generated_at = reportTimes.length ? maxIso(reportTimes) : maxIso(dataTimes);
  out.fromReport = reportTimes.length > 0;
  const keys = ["bot_status", "positions", "trades", "equity_snapshots", "strategies", "summary", "ai_usage"] as const;
  for (const draft of list) {
    out.warnings.push(...draft.warnings);
    out.hashes.push(...draft.hashes);
    for (const key of keys) {
      const value = draft[key];
      if (value === undefined) continue;
      if (out[key] !== undefined) throw new UploadError(`bot「${bot}」的 ${key} 有兩個來源,請改設定讓它們落在不同 bot`);
      out[key] = value as never;
    }
  }
  if (!out.generated_at) throw new UploadError(`bot「${bot}」沒有任何時間`);
  return out;
}

function toReport(draft: Draft): Report {
  const report = {
    schema: "aiwr/v1" as const,
    bot: draft.bot,
    generated_at: draft.generated_at!,
    ...(draft.bot_status ? { bot_status: draft.bot_status } : {}),
    ...(draft.positions ? { positions: draft.positions } : {}),
    ...(draft.trades && draft.trades.length > 0 ? { trades: draft.trades } : {}),
    ...(draft.equity_snapshots && draft.equity_snapshots.length > 0 ? { equity_snapshots: draft.equity_snapshots } : {}),
    ...(draft.strategies ? { strategies: draft.strategies } : {}),
    ...(draft.summary ? { summary: draft.summary } : {}),
    ...(draft.ai_usage && draft.ai_usage.length > 0 ? { ai_usage: draft.ai_usage } : {}),
  };
  const parsed = reportSchema.safeParse(report, { error: zodV3Messages });
  if (!parsed.success) {
    const msg = dropIssuesAfterTypeError(parsed.error.issues).map((issue) => `${issue.path.join(".") || "(根)"}: ${issue.message}`).join("; ");
    throw new UploadError(`組成的「${draft.bot}」不符合 aiwr/v1:${msg}`);
  }
  return parsed.data;
}

/** 失敗訊息前面的來源名稱,看得出是哪一個來源、哪一種。 */
function sourceLabel(source: UploadConfig["sources"][number]): string {
  const bot = "parent_bot" in source ? source.parent_bot : source.bot;
  return `${source.type}${bot ? ` ${bot}` : ""}`;
}

/**
 * 每個來源各自獨立:一個來源的檔案有問題(UploadError),只有它不送,其他來源照常。
 * 同一個來源不會只送一半。全部來源都失敗就丟錯;不是 UploadError 的錯(程式問題)照舊往外丟。
 */
export function buildReports(config: UploadConfig, configDir: string, io: Io, wm: Watermark, now: Date = new Date()): BuiltUpload {
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  const failures: string[] = [];
  for (const source of config.sources) {
    try {
      if (source.type === "crypto_paper") drafts.push(...mapCrypto(source, configDir, io, wm));
      else if (source.type === "tw_paper") drafts.push(...mapTwPaper(source, configDir, io, wm));
      else if (source.type === "tw_real") drafts.push(...mapTwReal(source, configDir, io));
      else if (source.type === "report") drafts.push(...mapReportSource(source, configDir, io));
      else {
        const mapped = mapAiUsage(source, configDir, io, now);
        skipped.push(...mapped.warnings);
        if (mapped.draft) drafts.push(mapped.draft);
      }
    } catch (e) {
      if (!(e instanceof UploadError)) throw e;
      failures.push(`${sourceLabel(source)}:${e.message}`);
    }
  }
  if (drafts.length === 0 && failures.length > 0) throw new UploadError(failures.join("\n"));
  const groups = new Map<string, Draft[]>();
  for (const draft of drafts) {
    const list = groups.get(draft.bot) ?? [];
    list.push(draft);
    groups.set(draft.bot, list);
  }
  const merged = [...groups.keys()]
    .sort((a, b) => a.localeCompare(b, "zh-Hant"))
    .map((bot) => mergeDrafts(groups.get(bot)!));
  const hashesByBot: Record<string, string[]> = {};
  for (const draft of merged) {
    if (draft.hashes.length) hashesByBot[draft.bot] = [...new Set(draft.hashes)].sort();
  }
  return {
    reports: merged.map(toReport),
    warnings: [...skipped, ...merged.flatMap((draft) => draft.warnings)],
    failures,
    hashesByBot,
  };
}
