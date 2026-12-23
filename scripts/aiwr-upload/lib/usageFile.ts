import { z } from "zod";
import { aiUsageSchema } from "@/lib/import/schema";
import { dropIssuesAfterTypeError, zodV3Messages } from "@/lib/zodV3Messages";
import { parseAgyUsage } from "./agyUsage";

/**
 * 讀本機用量檔,轉成 aiwr/v1 的 ai_usage 陣列。
 * 接受:
 * - { "ai_usage": [ ... ] }
 * - 陣列,或單筆 { service, used_pct, as_of }
 * - `agy usage --json` 的原始輸出(轉成一筆 Antigravity)
 * 不合法則回錯誤文字,不猜、不留下半份。
 */

export type UsageFileResult =
  | { ok: true; items: z.infer<typeof aiUsageSchema>[] }
  | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function isAgy(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if ("ai_usage" in value || "service" in value) return false;
  return "status" in value && "command" in value;
}

function validateItems(raw: unknown): UsageFileResult {
  const parsed = z.array(aiUsageSchema).max(10, "最多 10 筆").safeParse(raw, { error: zodV3Messages });
  if (!parsed.success) {
    const msg = dropIssuesAfterTypeError(parsed.error.issues)
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "(根)"}: ${issue.message}`)
      .join("; ");
    return { ok: false, error: msg };
  }
  if (parsed.data.length === 0) return { ok: false, error: "沒有任何用量項目" };
  return { ok: true, items: parsed.data };
}

export function usageItemsFromFile(text: string, now: Date): UsageFileResult {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "不是合法 JSON" };
  }
  if (isAgy(value)) {
    const parsed = parseAgyUsage(value, now);
    if (!parsed.ok) return parsed;
    return validateItems([parsed.item]);
  }
  if (Array.isArray(value)) return validateItems(value);
  if (isRecord(value) && "ai_usage" in value) {
    if (!Array.isArray(value.ai_usage)) return { ok: false, error: "ai_usage 應該是陣列" };
    return validateItems(value.ai_usage);
  }
  if (isRecord(value) && "service" in value) return validateItems([value]);
  return { ok: false, error: "看不懂的用量檔(需要 ai_usage 陣列,或 agy usage --json)" };
}
