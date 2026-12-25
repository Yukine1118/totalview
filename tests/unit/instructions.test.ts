import { describe, expect, it } from "vitest";
import { BLOCKS, buildInstruction, needsAccountChoice, validateBotName, type BlockId } from "@/lib/import/instructions";
import { BEGIN, END, parseImport } from "@/lib/import/parse";

const ids = BLOCKS.map((b) => b.id);

/** 所有非空的區塊組合(2^9 - 1 = 511 種) */
function* combos(): Generator<BlockId[]> {
  for (let mask = 1; mask < 1 << ids.length; mask++) yield ids.filter((_, i) => mask & (1 << i));
}

describe("buildInstruction", () => {
  it("每一種區塊組合 × 兩種市場,產生的範例都能通過匯入檢查,且 bot 名稱正確", () => {
    let n = 0;
    for (const blocks of combos()) {
      for (const market of ["TW", "CRYPTO"] as const) {
        const text = buildInstruction({ bot: "台股模擬交易室", blocks, market });
        const r = parseImport(text);
        const problems = [...r.globalIssues, ...r.blocks.flatMap((b) => b.issues.map((i) => `${i.path} ${i.message}`))];
        expect(problems, `${blocks.join(",")} ${market}`).toEqual([]);
        expect(r.blocks).toHaveLength(1);
        expect(r.blocks[0].bot).toBe("台股模擬交易室");
        n++;
      }
    }
    expect(n).toBe(1022);
  });

  it("選了帳戶時,每一種組合的範例也都能匯入", () => {
    for (const blocks of combos()) {
      for (const account of ["real", "paper"] as const) {
        const r = parseImport(buildInstruction({ bot: "虛構 bot", blocks, market: "TW", account }));
        const problems = [...r.globalIssues, ...r.blocks.flatMap((b) => b.issues.map((i) => `${i.path} ${i.message}`))];
        expect(problems, `${blocks.join(",")} ${account}`).toEqual([]);
      }
    }
  });

  it("只列出勾選區塊的規則", () => {
    const text = buildInstruction({ bot: "x", blocks: ["summary"], market: "TW" });
    expect(text).toContain("- summary");
    expect(text).not.toContain("- bot_status");
  });
});

describe("account 選擇(第 7 項)", () => {
  /** 從指令裡拿出範例 JSON */
  function example(text: string): { trades?: { account: string }[]; equity_snapshots?: { account: string }[] } {
    // 規則第 1 條也寫到了標記,所以取最後一組
    return JSON.parse(text.slice(text.lastIndexOf(BEGIN) + BEGIN.length, text.lastIndexOf(END)));
  }
  const accountsOf = (text: string) => {
    const o = example(text);
    return [...(o.trades ?? []), ...(o.equity_snapshots ?? [])].map((x) => x.account);
  };

  it("needsAccountChoice:有交易或快照、沒有持股才要選", () => {
    expect(needsAccountChoice(["trades"])).toBe(true);
    expect(needsAccountChoice(["equity", "summary"])).toBe(true);
    expect(needsAccountChoice(["trades", "positions_real"])).toBe(false);
    expect(needsAccountChoice(["equity", "positions_paper"])).toBe(false);
    expect(needsAccountChoice(["summary", "bot_status"])).toBe(false);
  });

  it("沒選帳戶:指令最前面和規則裡都明寫要確認 account", () => {
    const text = buildInstruction({ bot: "x", blocks: ["trades", "equity"], market: "TW" });
    expect(text.startsWith("⚠️ 請先確認帳戶")).toBe(true);
    expect(text).toContain('trades、equity_snapshots 的 "account" 要寫 "real"(真實帳戶)或 "paper"(模擬帳戶)');
    expect(text).toContain("只是佔位");
    expect(text.match(/請先確認帳戶/g)).toHaveLength(2);
  });

  it("選了真實 / 模擬:範例用選的帳戶,沒有佔位提醒", () => {
    for (const account of ["real", "paper"] as const) {
      const text = buildInstruction({ bot: "x", blocks: ["trades", "equity"], market: "CRYPTO", account });
      expect(accountsOf(text)).toEqual([account, account]);
      expect(text).not.toContain("請先確認帳戶");
      expect(text).toContain(`"account" 固定寫 "${account}"`);
    }
  });

  it("選了帳戶時,規則只列出有勾的區塊(審查 R6)", () => {
    const only = (blocks: ("trades" | "equity")[]) => buildInstruction({ bot: "x", blocks, market: "TW", account: "real" });
    expect(only(["trades"])).toContain('- 帳戶:trades 的 "account" 固定寫 "real"');
    expect(only(["trades"])).not.toContain("equity_snapshots 的");
    expect(only(["equity"])).toContain('- 帳戶:equity_snapshots 的 "account" 固定寫 "real"');
    expect(only(["trades", "equity"])).toContain('- 帳戶:trades、equity_snapshots 的 "account" 固定寫 "real"');
  });

  it("勾了持股時照持股決定,不看選擇,也不提醒", () => {
    const real = buildInstruction({ bot: "x", blocks: ["positions_real", "trades", "equity"], market: "TW", account: "paper" });
    expect(accountsOf(real)).toEqual(["real", "real"]);
    expect(real).not.toContain("請先確認帳戶");
    expect(real).not.toContain("固定寫");
    const paper = buildInstruction({ bot: "x", blocks: ["positions_paper", "equity"], market: "TW" });
    expect(accountsOf(paper)).toEqual(["paper"]);
    expect(paper).not.toContain("請先確認帳戶");
  });

  it("沒有交易和快照時不提醒", () => {
    expect(buildInstruction({ bot: "x", blocks: ["summary"], market: "TW" })).not.toContain("請先確認帳戶");
  });
});

describe("validateBotName", () => {
  it("擋掉空白、過長、有引號的名稱", () => {
    expect(validateBotName("")).not.toBeNull();
    expect(validateBotName("a".repeat(65))).not.toBeNull();
    expect(validateBotName('ab"c')).not.toBeNull();
    expect(validateBotName("幣圈情報員")).toBeNull();
  });
});
