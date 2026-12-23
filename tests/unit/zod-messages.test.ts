import { describe, expect, it } from "vitest";
import { parseImport } from "@/lib/import/parse";
import { parseConfig } from "../../scripts/aiwr-upload/lib/config";
import { usageItemsFromFile } from "../../scripts/aiwr-upload/lib/usageFile";

/**
 * 鎖住 zod v3 → v4 升級前後的錯誤訊息(繁中自訂訊息,以及沒有自訂時沿用的 v3 英文字句)。
 * 預期值是依 zod v3 的行為寫的;升級後必須維持一樣。
 */

const T = "2026-11-20T08:00:00Z";
const base = { schema: "aiwr/v1", bot: "a", generated_at: T };
const status = { status: "ok", last_run_at: T, as_of: T };

function messages(report: unknown): string[] {
  const r = parseImport(JSON.stringify(report, null, 2));
  return r.blocks.flatMap((b) => b.issues.map((i) => `${i.path}:${i.message}`));
}

describe("匯入錯誤訊息(和 zod v3 一樣)", () => {
  it("缺少欄位 / null / 型別錯", () => {
    expect(messages({ ...base, bot_status: { last_run_at: T, as_of: T } })).toEqual(["bot_status.status:缺少這個必填欄位"]);
    expect(messages({ ...base, bot_status: { ...status, status: null } })).toEqual(["bot_status.status:不能是 null"]);
    expect(messages({ ...base, bot: null, bot_status: status })).toEqual(["bot:不能是 null"]);
    expect(messages({ ...base, bot: 123, bot_status: status })).toEqual(["bot:應該是文字"]);
    expect(messages({ ...base, generated_at: 1, bot_status: status })).toEqual(["generated_at:應該是文字(時間)"]);
  });

  it("enum / literal 用 schema 上的訊息", () => {
    expect(messages({ ...base, bot_status: { ...status, status: "good" } })).toEqual(['bot_status.status:只能是 "ok"、"warn" 或 "stop"']);
    expect(messages({ ...base, schema: "aiwr/v2", bot_status: status })).toEqual(['schema:必須是 "aiwr/v1"']);
    // v3 的 literal 缺少時是 invalid_literal,不會變成「缺少這個必填欄位」
    expect(messages({ bot: "a", generated_at: T, bot_status: status })).toEqual(['schema:必須是 "aiwr/v1"']);
  });

  it("check 的自訂訊息", () => {
    expect(messages({ ...base, bot: "  ", bot_status: status })).toEqual(["bot:不能是空字串"]);
    expect(messages({ ...base, generated_at: "abc", bot_status: status })).toEqual([
      "generated_at:時間格式要像 2026-11-20T14:35:00+08:00(必須有時區)",
      "generated_at:不是有效的日期時間",
    ]);
    expect(messages({ ...base, ai_usage: [{ service: "Claude Pro", used_pct: 150, as_of: T }] })).toEqual(["ai_usage[0].used_pct:介於 0–100"]);
    expect(messages({ ...base, ai_usage: [{ service: "ChatGPT", used_pct: 1, as_of: T }] })).toEqual([
      'ai_usage[0].service:只能是 "Claude Pro"、"Gemini Pro"、"Antigravity"、"Grok Premium"、"Google AI Studio"',
    ]);
    expect(messages({ ...base, positions: [{ account: "paper", as_of: T, items: "x" }] })).toEqual(["positions[0].items:應該是陣列 [ ... ]"]);
  });

  it("沒有自訂訊息時沿用 v3 的英文字句", () => {
    const strategy = { name: "s", market: "TW", return_pct: null, max_drawdown_pct: null, oos_return_pct: null };
    expect(messages({ ...base, strategies: { as_of: T, items: [{ ...strategy, trades: -1 }] } })).toEqual([
      "strategies.items[0].trades:Number must be greater than or equal to 0",
    ]);
    expect(messages({ ...base, strategies: { as_of: T, items: [{ ...strategy, trades: 1.5 }] } })).toEqual(["strategies.items[0].trades:應該是整數"]);
    expect(messages({ ...base, ai_usage: [{ service: "Claude Pro", used_pct: 1, source: "x", as_of: T }] })).toEqual([
      "ai_usage[0].source:Invalid enum value. Expected 'auto' | 'manual', received 'x'",
    ]);
  });

  it("只有多餘欄位時,整體檢查仍會執行(和 v3 一樣)", () => {
    expect(messages({ ...base, foo: 1 })).toEqual(["(整個物件):不認得的欄位:foo(請檢查拼字)", "(整個物件):至少要有一個資料區塊(例如 bot_status)"]);
  });

  it("有型別錯誤時,不做整體檢查(和 v3 一樣)", () => {
    expect(messages({ schema: "aiwr/v1", generated_at: T })).toEqual(["bot:缺少這個必填欄位"]);
  });

  it("positions 同一個 account 重複", () => {
    const p = { account: "paper", as_of: T, items: [] };
    expect(messages({ ...base, positions: [p, p] })).toEqual(["positions:positions 裡同一個 account 只能出現一次"]);
  });

  it("預設值:source 沒寫時是 manual", () => {
    const r = parseImport(JSON.stringify({ ...base, ai_usage: [{ service: "Claude Pro", used_pct: 1, as_of: T }] }));
    expect(r.ok).toBe(true);
    expect(r.blocks[0].report?.ai_usage?.[0].source).toBe("manual");
  });
});

describe("上傳腳本設定檔錯誤訊息(和 zod v3 一樣)", () => {
  const endpoint = "https://example.com/api/ingest";
  const report = { type: "report", file: "a.md" };
  const err = (raw: unknown) => {
    try {
      parseConfig(raw);
    } catch (e) {
      return (e as Error).message;
    }
    return "";
  };

  it("各種 v3 預設訊息", () => {
    expect(err({ endpoint: "not a url", sources: [report] })).toBe("設定檔格式不對:\nendpoint: Invalid url");
    expect(err({ endpoint })).toBe("設定檔格式不對:\nsources: Required");
    expect(err({ endpoint, sources: [] })).toBe("設定檔格式不對:\nsources: Array must contain at least 1 element(s)");
    expect(err({ endpoint, sources: [report], foo: 1 })).toBe("設定檔格式不對:\n(根): Unrecognized key(s) in object: 'foo'");
    expect(err({ endpoint, sources: [{ type: "nope" }] })).toBe(
      "設定檔格式不對:\nsources.0.type: Invalid discriminator value. Expected 'crypto_paper' | 'tw_paper' | 'tw_real' | 'report' | 'ai_usage'",
    );
    expect(err({ endpoint, sources: [{ type: "report", file: "" }] })).toBe(
      "設定檔格式不對:\nsources.0.file: String must contain at least 1 character(s)",
    );
    expect(err({ endpoint, sources: [{ type: "report", file: 1 }] })).toBe("設定檔格式不對:\nsources.0.file: Expected string, received number");
  });

  it("endpoint 不會被改寫,預設值照舊", () => {
    const cfg = parseConfig({ endpoint: "https://Example.com/api/ingest", sources: [{ type: "tw_real", bot: "b", root: ".", holdings: "h.csv" }] });
    expect(cfg.endpoint).toBe("https://Example.com/api/ingest");
    const src = cfg.sources[0];
    expect(src.type === "tw_real" && src.currency).toBe("TWD");
    expect(src.type === "tw_real" && src.cost_means).toBe("unit");
  });
});

describe("本機用量檔錯誤訊息(和 zod v3 一樣)", () => {
  const now = new Date(T);
  it("自訂訊息與 v3 預設訊息", () => {
    expect(usageItemsFromFile(JSON.stringify([{ service: "X", used_pct: 1, as_of: T }]), now)).toEqual({
      ok: false,
      error: '0.service: 只能是 "Claude Pro"、"Gemini Pro"、"Antigravity"、"Grok Premium"、"Google AI Studio"',
    });
    expect(usageItemsFromFile(JSON.stringify([{ service: "Claude Pro", as_of: T }]), now)).toEqual({ ok: false, error: "0.used_pct: 必填" });
    expect(usageItemsFromFile(JSON.stringify([{ service: "Claude Pro", used_pct: 1, as_of: T, x: 1 }]), now)).toEqual({
      ok: false,
      error: "0: Unrecognized key(s) in object: 'x'",
    });
  });
});

describe("型別錯誤後面不多出檢查錯誤(和 zod v3 一樣)", () => {
  it("字串欄位給陣列,只報「應該是文字」", () => {
    expect(messages({ ...base, bot: [], bot_status: status })).toEqual(["bot:應該是文字"]);
    expect(messages({ ...base, bot_status: { ...status, note: [] } })).toEqual(["bot_status.note:應該是文字"]);
  });

  it("陣列欄位給字串,只報型別錯誤", () => {
    expect(messages({ ...base, positions: "ab" })).toEqual(["positions:Expected array, received string"]);
  });

  const endpoint = "https://example.com/api/ingest";
  const err = (raw: unknown) => {
    try {
      parseConfig(raw);
    } catch (e) {
      return (e as Error).message;
    }
    return "";
  };

  it("設定檔:字串欄位給陣列、陣列欄位給字串,只報型別錯誤", () => {
    expect(err({ endpoint, sources: [{ type: "report", file: "a.md" }], watermark: [] })).toBe(
      "設定檔格式不對:\nwatermark: Expected string, received array",
    );
    expect(err({ endpoint, sources: "" })).toBe("設定檔格式不對:\nsources: Expected array, received string");
  });

  it("設定檔:sources 元素不是物件、或 type 不對", () => {
    const disc = "Invalid discriminator value. Expected 'crypto_paper' | 'tw_paper' | 'tw_real' | 'report' | 'ai_usage'";
    expect(err({ endpoint, sources: [null] })).toBe("設定檔格式不對:\nsources.0: Expected object, received null");
    expect(err({ endpoint, sources: [123] })).toBe("設定檔格式不對:\nsources.0: Expected object, received number");
    expect(err({ endpoint, sources: ["report"] })).toBe("設定檔格式不對:\nsources.0: Expected object, received string");
    expect(err({ endpoint, sources: [[]] })).toBe("設定檔格式不對:\nsources.0: Expected object, received array");
    expect(err({ endpoint, sources: [{}] })).toBe(`設定檔格式不對:\nsources.0.type: ${disc}`);
    expect(err({ endpoint, sources: [{ type: 123 }] })).toBe(`設定檔格式不對:\nsources.0.type: ${disc}`);
  });

  it("trades 超過安全整數時拒絕(v4 行為,已知和 v3 不同)", () => {
    const strategy = { name: "s", market: "TW", return_pct: null, max_drawdown_pct: null, oos_return_pct: null };
    expect(messages({ ...base, strategies: { as_of: T, items: [{ ...strategy, trades: 2 ** 53 }] } })).toEqual([
      "strategies.items[0].trades:應該是整數",
    ]);
  });
});
