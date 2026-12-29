import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { parseImport } from "@/lib/import/parse";

// 把 Apps Script 原檔載入 Node,直接測它的純函式(不需要 Google)
const code = readFileSync(path.join(__dirname, "../../scripts/tasks-sync/Code.gs"), "utf8");
const ctx: Record<string, unknown> = {};
vm.createContext(ctx);
vm.runInContext(code, ctx);
const build = ctx.aiwrBuildReport as (values: string[][], config: Record<string, string>, nowIso: string) => unknown;

const HEADER = ["編號", "給誰", "任務", "優先", "狀態", "一句回報", "結果連結", "更新日期", "案子", "要你做什麼", "其他欄"];
const NOW = "2026-12-25T12:00:00+08:00";

describe("Apps Script(scripts/tasks-sync/Code.gs)", () => {
  it("產生的內容可以通過網站的匯入檢查", () => {
    const values = [
      HEADER,
      ["1", "AI 甲", "DEMO 任務一", "高", "進行中", "DEMO 回報", "https://example.com/x", "2026/12/24", "案子甲、案子乙", "看一下", "x"],
      ["", "AI 乙", "沒有編號的列", "", "待辦", "", "", "2026-12-1", "", "", ""],
      ["3", "", "", "", "", "", "", "", "", "", ""], // 沒有任務 → 略過
    ];
    const report = build(values, { CASE_ORDER: "案子乙,案子甲", AGENTS: "AI 甲、AI 乙", OWNER: "使用者" }, NOW);
    const r = parseImport(JSON.stringify(report));
    expect(r.globalIssues).toEqual([]);
    expect(r.blocks[0].issues).toEqual([]);
    expect(r.ok).toBe(true);
    const tasks = (report as { tasks: { items: { id: string; updated: string; cases: string[] }[]; case_order: string[]; owner: string } }).tasks;
    expect(tasks.items).toHaveLength(2);
    expect(tasks.items[0]).toMatchObject({ id: "1", updated: "2026-12-24", cases: ["案子甲", "案子乙"] });
    expect(tasks.items[1]).toMatchObject({ id: "R3", updated: "2026-12-01" });
    expect(tasks.case_order).toEqual(["案子乙", "案子甲"]);
    expect(tasks.owner).toBe("使用者");
  });

  it("超過長度的欄位會截短,不會讓整批被拒絕", () => {
    const values = [HEADER, ["1", "AI", "字".repeat(600), "", "", "回".repeat(1200), "", "", "", "要".repeat(400), ""]];
    const r = parseImport(JSON.stringify(build(values, {}, NOW)));
    expect(r.ok).toBe(true);
  });

  it("欄位名稱被改掉時直接報錯(不送不完整的資料)", () => {
    const bad = HEADER.map((h) => (h === "案子" ? "專案" : h));
    expect(() => build([bad], {}, NOW)).toThrow("案子");
  });

  it("程式裡沒有試算表 ID 或 token", () => {
    expect(code).not.toMatch(/spreadsheets\/d\/|openById|Bearer [A-Za-z0-9]/);
  });
});

describe("Apps Script 試跑摘要(checkTasks)", () => {
  const summarize = ctx.aiwrSummarize as (report: unknown, rows: number) => string;
  it("只有數字和編號,不含任務內容", () => {
    const values = [
      HEADER,
      ["1", "AI 甲", "秘密任務內容", "高", "進行中", "秘密回報", "", "2026-12-24", "", "", ""],
      ["", "AI 乙", "另一個秘密", "", "待辦", "", "", "", "案子甲", "", ""],
    ];
    const out = summarize(build(values, { OWNER: "使用者" }, NOW), 2);
    expect(out).toContain("要送出的任務列數:2");
    expect(out).toContain("沒填「案子」的列:1");
    expect(out).toContain("沒填「編號」的列(會用列號代替):R3");
    expect(out).toContain("你的名字(OWNER):已設定");
    expect(out).not.toMatch(/秘密|案子甲|使用者/);
  });
});

describe("Apps Script 產生 token(createTasksToken)", () => {
  it("64 個英數字,每次都不同", async () => {
    const { randomUUID } = await import("node:crypto");
    const make = ctx.aiwrNewToken as (uuid: () => string) => string;
    const a = make(randomUUID);
    const b = make(randomUUID);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});
