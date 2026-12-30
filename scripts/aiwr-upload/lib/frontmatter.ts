import { parse as parseYaml } from "yaml";
import { UploadError } from "./types";

/**
 * 報告開頭的 YAML。用 YAML 1.2 core:巢狀的 sources 清單可以解析,
 * 時間維持文字(不會被轉成 Date,避免時區被改掉)。
 */
export function parseFrontmatter(md: string): { data: Record<string, unknown>; body: string } {
  const text = md.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) throw new UploadError("報告開頭要是 --- 的 YAML frontmatter");
  const end = text.indexOf("\n---", 4);
  if (end < 0) throw new UploadError("報告的 frontmatter 沒有結束的 ---");
  const raw = text.slice(4, end);
  const body = text.slice(end + 4).replace(/^\n/, "");
  let data: unknown;
  try {
    data = parseYaml(raw, { schema: "core" });
  } catch (e) {
    throw new UploadError(`報告 frontmatter 不是合法的 YAML:${e instanceof Error ? e.message.split("\n")[0] : "解析失敗"}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new UploadError("報告 frontmatter 必須是一組欄位");
  return { data: data as Record<string, unknown>, body };
}

/** 只取字串或數字。物件、清單(例如 sources)不當成文字送出。 */
export function yamlScalar(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key];
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/** 某個標題底下的文字,到下一個同級或更高的標題為止。找不到回 null。 */
export function extractSection(body: string, title: string): string | null {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let start = -1;
  let level = 0;
  const wanted = title.trim();
  for (let i = 0; i < lines.length; i++) {
    const match = /^(#{1,6})\s+(.*?)\s*$/.exec(lines[i]);
    if (!match) continue;
    const text = match[2].trim();
    if (text === wanted || text.includes(wanted)) {
      start = i + 1;
      level = match[1].length;
      break;
    }
  }
  if (start < 0) return null;
  const buf: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const match = /^(#{1,6})\s+/.exec(lines[i]);
    if (match && match[1].length <= level) break;
    buf.push(lines[i]);
  }
  return buf.join("\n").trim();
}

function splitRow(line: string): string[] {
  const parts = line.split("|").map((cell) => cell.trim());
  if (parts.length && parts[0] === "") parts.shift();
  if (parts.length && parts[parts.length - 1] === "") parts.pop();
  return parts;
}

function isSeparator(line: string): boolean {
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export type CloseTable = {
  /** 代號和收盤都有值的列。 */
  rows: { symbol: string; close: string }[];
  /** 有代號、但收盤是空白(或只有 -- 這類無成交記號)的列。 */
  blank: string[];
};

/** 空白,或只有 - / -- / — 這類「無成交」記號。 */
function isBlankClose(close: string): boolean {
  return close === "" || /^[-－—–]+$/.test(close);
}

/**
 * 比對標題前先統一寫法:檔數(六檔、7檔、７檔)不管幾檔都算同一個標題,全形括號、
 * Google 文件匯出的反斜線(\_、\(、\))、粗體星號和多餘空白也不影響。
 * 這樣多買或賣掉一檔、標題變成「持股七檔…」時,仍對得到。
 */
function normalizeHeading(text: string): string {
  return text
    .replace(/\\([_().*-])/g, "$1")
    .replace(/\*/g, "")
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/\s+/g, "")
    .replace(/[一二三四五六七八九十兩\d]+檔/g, "N檔");
}

/**
 * 嚴格比對(給字很少的預設標題用):去掉前面的編號(3)、3.、三、)後,要以指定文字開頭,
 * 後面只能是結尾或括號說明。「模擬持股體檢」「持股體檢（昨日）」「持股體檢摘要」都不算。
 */
function matchesStrictly(title: string, wanted: string): boolean {
  const text = title.replace(/^(?:\(?[\d一二三四五六七八九十]+[).、．:：])+/, "");
  if (!text.startsWith(wanted)) return false;
  const rest = text.slice(wanted.length);
  return rest === "" || (rest.startsWith("(") && !/模擬|昨|前一|上週|上周/.test(rest));
}

/**
 * 從某個標題底下的 markdown 表格讀收盤價。
 * 標題(完全相同或包含,檔數不同也算)、代號欄、收盤欄都由呼叫端指定。表格裡多出來的欄(漲跌)不送。
 * 只有在對到的標題底下真的有「含代號欄和收盤欄」的表格才算找到;
 * 對到的標題底下沒有這種表格,就繼續往後找下一個對得到的標題。
 * 都找不到回 null,讓呼叫端分得出「沒有這段」和「這段沒有資料」(改試下一個標題或報錯)。
 * 對到標題、底下也有表格,但表格都缺代號欄或收盤欄 → 丟錯並列出表頭,方便改設定。
 * strict:標題用嚴格比對,而且只看標題正下方的表格,不看更深的小標題底下(那裡可能是比較表或模擬表)。
 */
export function findCloseTable(
  md: string,
  heading: string,
  symbolHeader: string,
  closeHeader: string,
  { strict = false }: { strict?: boolean } = {},
): CloseTable | null {
  const lines = md.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
  const wanted = normalizeHeading(heading);
  // 空白標題「包含」在任何標題裡,不能拿來找。
  if (!wanted) return null;
  let inSection = false;
  /** 嚴格比對時,已經進到段落裡的小標題底下:這裡的表格不算。 */
  let inSubsection = false;
  let level = 0;
  /** 目前這個表格的表頭;null 表示不在表格裡。 */
  let headers: string[] | null = null;
  let symbolIndex = -1;
  let closeIndex = -1;
  let wrongHeaders: string[] | null = null;
  const rows: { symbol: string; close: string }[] = [];
  const blank: string[] = [];
  const usable = () => headers !== null && symbolIndex >= 0 && closeIndex >= 0;
  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (headingMatch) {
      if (usable()) return { rows, blank };
      headers = null;
      // 段落裡的小標題:段落還沒結束,繼續在這段找表格。
      if (inSection && headingMatch[1].length > level) {
        inSubsection = true;
        continue;
      }
      // 段落結束(或還沒進段落):看這個標題是不是要找的。
      const title = normalizeHeading(headingMatch[2]);
      inSection = strict ? matchesStrictly(title, wanted) : title.includes(wanted);
      inSubsection = false;
      level = headingMatch[1].length;
      continue;
    }
    if (!inSection || (strict && inSubsection)) continue;
    if (!line.trim().startsWith("|")) {
      // 不是表格的一行:表格到這裡結束。有能用的表格就回傳,否則在這段繼續找下一個表格。
      if (usable()) return { rows, blank };
      headers = null;
      continue;
    }
    if (!headers) {
      if (isSeparator(line)) continue;
      headers = splitRow(line);
      symbolIndex = headers.findIndex((h) => h === symbolHeader);
      closeIndex = headers.findIndex((h) => h === closeHeader);
      if (!usable()) wrongHeaders ??= headers;
      continue;
    }
    if (isSeparator(line) || !usable()) continue;
    const cells = splitRow(line);
    const symbol = cells[symbolIndex]?.trim() ?? "";
    const close = cells[closeIndex]?.trim() ?? "";
    if (!symbol) continue;
    if (isBlankClose(close)) {
      blank.push(symbol);
      continue;
    }
    rows.push({ symbol, close });
  }
  if (usable()) return { rows, blank };
  if (wrongHeaders) {
    throw new UploadError(`收盤價表格找不到欄位「${symbolHeader}」或「${closeHeader}」。表頭是:${wrongHeaders.join("、")}`);
  }
  return null;
}

/** 只要有值的列;找不到標題回空陣列。 */
export function closePricesFromMarkdown(
  md: string,
  heading: string,
  symbolHeader: string,
  closeHeader: string,
): { symbol: string; close: string }[] {
  return findCloseTable(md, heading, symbolHeader, closeHeader)?.rows ?? [];
}
