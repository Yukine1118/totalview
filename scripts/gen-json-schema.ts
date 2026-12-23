/** 由 src/lib/import/schema.ts 產生 docs/aiwr-v1.schema.json(改了格式後執行 npm run gen:schema) */
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { reportSchema } from "../src/lib/import/schema";

/**
 * 用 zod v4 內建的 z.toJSONSchema(),輸出和原本 zod-to-json-schema 的檔案一致:
 * - target draft-7:$schema 是 draft-07。
 * - io "input":有 default 的欄位(ai_usage.source)不算必填,和 Grok 要送的內容一致。
 * - reused "inline":重複用到的 schema(時間、幣別)直接展開,不產生 $ref。
 * - unrepresentable "any":refine(時間能不能解析、至少一個區塊)無法用 JSON Schema 表達,略過(舊檔也沒有)。
 */
const raw = z.toJSONSchema(reportSchema, {
  target: "draft-7",
  io: "input",
  reused: "inline",
  unrepresentable: "any",
}) as unknown as Record<string, unknown>;

const SAFE_INT_BOUNDS = new Set([Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]);

/** 和舊檔相同的欄位順序(JSON 內容相同,只是讓 diff 乾淨) */
const KEY_ORDER = [
  "$ref",
  "type",
  "const",
  "enum",
  "anyOf",
  "properties",
  "items",
  "minLength",
  "maxLength",
  "minimum",
  "exclusiveMinimum",
  "maximum",
  "exclusiveMaximum",
  "pattern",
  "format",
  "required",
  "additionalProperties",
  "minItems",
  "maxItems",
  "default",
];

/**
 * 把內建輸出整理成舊檔的樣子:
 * - v4 的 .int() 會自動加上安全整數範圍(±9007199254740991);舊檔沒有,移除。
 * - 沒有其他限制的可空數字,v4 輸出 type: ["number", "null"];改回舊檔的 anyOf 寫法。
 * - 欄位依 KEY_ORDER 排序;properties 底下的欄位名稱維持原本順序。
 */
function normalize(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(normalize);
  if (!node || typeof node !== "object") return node;
  const src = node as Record<string, unknown>;
  // v4 對「沒有其他限制的可空數字」輸出 type: ["number", "null"];舊檔一律是 anyOf: [{type:"number"},{type:"null"}],改回舊寫法
  if (Array.isArray(src.type) && src.type.length === 2 && src.type.includes("null") && Object.keys(src).length === 1) {
    const other = src.type.find((t) => t !== "null");
    return { anyOf: [{ type: other }, { type: "null" }] };
  }
  const out: Record<string, unknown> = {};
  const keys = Object.keys(src).sort((a, b) => rank(a) - rank(b));
  for (const key of keys) {
    const value = src[key];
    if (src.type === "integer" && (key === "minimum" || key === "maximum") && SAFE_INT_BOUNDS.has(value as number)) continue;
    if (key === "properties" && value && typeof value === "object") {
      out[key] = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, normalize(v)]));
    } else if (key === "items" || key === "anyOf") {
      out[key] = normalize(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function rank(key: string): number {
  const i = KEY_ORDER.indexOf(key);
  return i === -1 ? KEY_ORDER.length : i;
}

// 舊檔的外層:{ $ref, definitions: { "aiwr-v1": ... }, $schema }
const { $schema, ...body } = raw;
const schema = {
  $ref: "#/definitions/aiwr-v1",
  definitions: { "aiwr-v1": normalize(body) },
  $schema,
};

writeFileSync("docs/aiwr-v1.schema.json", JSON.stringify(schema, null, 2) + "\n");
console.log("wrote docs/aiwr-v1.schema.json");
