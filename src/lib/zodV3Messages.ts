import type { z } from "zod";

/**
 * zod v4 的預設英文錯誤訊息和 v3 不同。這裡把「沒有自訂訊息」的情況還原成 v3 的英文字句,
 * 讓升級前後使用者看到的錯誤一樣。用法:`schema.safeParse(value, { error: zodV3Messages })`。
 *
 * 有自訂訊息的欄位(schema 上的 `error`、check 上的訊息字串)優先,不會走到這裡。
 * 只涵蓋這個 repo 用到的 issue;其他情況回傳 undefined,交給 zod 預設。
 */

type RawIssue = Parameters<z.core.$ZodErrorMap>[0];

/** v3 的 getParsedType(只保留 JSON 與設定檔會遇到的型別) */
function v3TypeName(x: unknown): string {
  if (x === undefined) return "undefined";
  if (x === null) return "null";
  if (Array.isArray(x)) return "array";
  if (typeof x === "number") return Number.isNaN(x) ? "nan" : "number";
  if (x instanceof Date) return "date";
  if (x instanceof Map) return "map";
  if (x instanceof Set) return "set";
  if (x instanceof Promise) return "promise";
  return typeof x;
}

/** v3 的 util.joinValues */
function joinValues(values: readonly unknown[], separator = " | "): string {
  return values.map((v) => (typeof v === "string" ? `'${v}'` : String(v))).join(separator);
}

function invalidType(expected: string, input: unknown): string {
  if (input === undefined) return "Required";
  return `Expected ${expected}, received ${v3TypeName(input)}`;
}

/** 只讀需要的欄位;用寬鬆型別,避免綁死 v4 各小版的 issue 型別細節 */
type LooseIssue = {
  code?: string;
  expected?: string;
  input?: unknown;
  values?: readonly unknown[];
  keys?: readonly string[];
  format?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  exact?: boolean;
};

export const zodV3Messages: z.core.$ZodErrorMap = (raw: RawIssue) => {
  const issue = raw as unknown as LooseIssue;
  switch (issue.code) {
    case "invalid_type": {
      // v4 的 .int() 失敗是 invalid_type expected "int";v3 是 expected "integer", received "float"
      if (issue.expected === "int") return "Expected integer, received float";
      return invalidType(String(issue.expected), issue.input);
    }
    case "invalid_value": {
      // v4 把 v3 的 invalid_literal / invalid_enum_value 合成 invalid_value。
      // 這個 repo 的 enum 都至少兩個值,literal 只有一個值。
      const values = issue.values ?? [];
      if (values.length === 1) return `Invalid literal value, expected ${JSON.stringify(values[0])}`;
      // v3 的 enum 遇到非字串會回 invalid_type
      if (typeof issue.input !== "string") return invalidType(joinValues(values), issue.input);
      return `Invalid enum value. Expected ${joinValues(values)}, received '${issue.input}'`;
    }
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${joinValues(issue.keys ?? [], ", ")}`;
    case "invalid_union":
      return "Invalid input";
    case "invalid_format": {
      if (issue.format === "regex") return "Invalid";
      if (issue.format === "url") return "Invalid url";
      return issue.format ? `Invalid ${issue.format}` : undefined;
    }
    case "too_small": {
      const min = String(issue.minimum);
      if (issue.origin === "array") {
        return `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? "at least" : "more than"} ${min} element(s)`;
      }
      if (issue.origin === "string") {
        return `String must contain ${issue.exact ? "exactly" : issue.inclusive ? "at least" : "over"} ${min} character(s)`;
      }
      if (issue.origin === "number" || issue.origin === "int") {
        return `Number must be ${issue.exact ? "exactly equal to " : issue.inclusive ? "greater than or equal to " : "greater than "}${min}`;
      }
      return undefined;
    }
    case "too_big": {
      const max = String(issue.maximum);
      if (issue.origin === "array") {
        return `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? "at most" : "less than"} ${max} element(s)`;
      }
      if (issue.origin === "string") {
        return `String must contain ${issue.exact ? "exactly" : issue.inclusive ? "at most" : "under"} ${max} character(s)`;
      }
      if (issue.origin === "number" || issue.origin === "int") {
        return `Number must be ${issue.exact ? "exactly" : issue.inclusive ? "less than or equal to" : "less than"} ${max}`;
      }
      return undefined;
    }
    case "custom":
      return "Invalid input";
    default:
      return undefined;
  }
};

/**
 * v3 的 required_error / invalid_type_error:欄位缺少(undefined)用第一個訊息,其他型別錯誤用第二個。
 * 用在 schema 的 `error` 參數。
 */
export function typeError(required: string, invalid: string) {
  return (issue: { input?: unknown }) => (issue.input === undefined ? required : invalid);
}

/**
 * v3 的 superRefine 只在「沒有型別層級錯誤」時執行(子欄位的 check 失敗、多餘欄位不會擋)。
 * v4 預設只要有任何會中斷的 issue 就略過,用這個 `when` 還原 v3 的行為。
 */
export function v3RefineWhen(payload: { issues: readonly { code?: string; continue?: boolean; expected?: unknown }[] }): boolean {
  return payload.issues.every(
    (i) => i.continue === true || i.code === "unrecognized_keys" || (i.code === "invalid_type" && i.expected === "int"),
  );
}

/**
 * v3 遇到型別錯誤(invalid_type)就不再跑後面的檢查;v4 會繼續跑,
 * 例如字串欄位給了陣列時,除了「應該是文字」還會多一條「不能是空字串」(陣列有 length)。
 * 這裡把「同一個欄位、排在型別錯誤後面」的多餘錯誤拿掉,讓錯誤清單和 v3 一樣。
 * `.int()` 失敗在 v4 也是 invalid_type(expected "int"),但它不是「值的型別不對」,所以不當成型別錯誤。
 * 注意:v4 的 `.int()` 失敗本身就會中止同一欄位後面的檢查,所以 trades = -1.5 時仍會比 v3 少一條「不能小於 0」。
 */
export function dropIssuesAfterTypeError<T extends { code?: string; expected?: unknown; path: readonly PropertyKey[] }>(
  issues: readonly T[],
): T[] {
  const typeErrorPaths: string[][] = [];
  const out: T[] = [];
  for (const issue of issues) {
    const path = issue.path.map(String);
    // 同一個欄位,或它底下的欄位
    const shadowed = typeErrorPaths.some((p) => p.length <= path.length && p.every((seg, i) => seg === path[i]));
    if (shadowed) continue;
    out.push(issue);
    if (issue.code === "invalid_type" && issue.expected !== "int") typeErrorPaths.push(path);
  }
  return out;
}
