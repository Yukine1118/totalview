import { describe, expect, it } from "vitest";
import { dayLabel, buildHome, leadDay, prsToTasks, safeUrl, shortName, toTasks, type TasksPayload } from "@/lib/tasks/derive";

// 台北時間 2026-12-25 12:00
const now = new Date("2026-12-25T04:00:00Z");
const row = (o: Partial<TasksPayload["items"][number]> & { id: string; task: string }) => o;

const payload: TasksPayload = {
  as_of: "2026-12-25T11:00:00+08:00",
  owner: "使用者",
  case_order: ["案子乙", "案子甲"],
  agents: ["AI 甲", "AI 乙", "AI 丙"],
  items: [
    row({ id: "1", to: "AI 甲", task: "做 A 功能", priority: "高", status: "完成", updated: "2026-12-24", cases: ["案子甲"], ask: "看 A 的預覽" }),
    row({ id: "2", to: "AI 乙", task: "交給 AI 丙:整理 B。很長的說明", status: "進行中", updated: "2026-12-23", cases: ["案子甲"] }),
    row({ id: "3", to: "使用者", task: "自己決定 C", status: "待辦", updated: "2026-12-20", cases: ["案子乙"] }),
    row({ id: "4", to: "AI 甲", task: "等 D", status: "卡住", report: "缺資料", updated: "2026-12-22", cases: ["案子乙"] }),
    row({ id: "5", to: "AI 乙", task: "E", status: "完成", ask: "12/31 決定 E", updated: "2026-12-21", cases: ["案子乙"] }),
    row({ id: "6", to: "AI 乙", task: "F", status: "待辦", ask: "先放著:明年再說", updated: "2026-12-01", cases: ["案子丙"] }),
    row({ id: "7", to: "AI 甲", task: "G 很久沒動", status: "進行中", updated: "2026-12-10" }),
    row({ id: "8", to: "AI 乙", task: "聊天進度:案子甲", report: "案子甲有新進展", status: "完成", updated: "2026-12-25", cases: ["案子甲"] }),
  ],
};

describe("判斷規則", () => {
  const t = toTasks(payload, now);
  const byId = (id: string) => t.find((x) => x.id === id)!;

  it("有「要你做什麼」→ 等你;給使用者本人的未完成任務也算", () => {
    expect(byId("1").wait).toBe(true);
    expect(byId("3").wait).toBe(true);
    expect(byId("2").wait).toBe(false);
  });

  it("開頭寫日期且還沒到 → 還沒到日子,不催", () => {
    expect(byId("5").soon).toBe(true);
    expect(byId("5").wait).toBe(false);
  });

  it("開頭寫「先放著」→ 不催", () => {
    expect(byId("6").hold).toBe(true);
    expect(byId("6").wait).toBe(false);
  });

  it("「交給 X:」開頭時負責人是 X,名稱去掉前綴並截短", () => {
    expect(byId("2").who).toBe("AI 丙");
    expect(byId("2").name).toBe("整理 B");
  });

  it("聊天進度列用一句回報當名稱", () => {
    expect(byId("8").sync).toBe(true);
    expect(byId("8").name).toBe("案子甲有新進展");
  });
});

describe("buildHome", () => {
  const home = buildHome(toTasks(payload, now), [], payload, now);

  it("等你:高優先放第一區,其他放「比較不急」", () => {
    expect(home.waitCount).toBe(2);
    expect(home.waitNow.map((x) => x.id)).toEqual(["1"]);
    expect(home.waitLater.map((x) => x.id)).toEqual(["3"]);
  });

  it("沒有高優先時全部放第一區", () => {
    const p = { ...payload, items: payload.items.map((i) => ({ ...i, priority: "" })) };
    const h = buildHome(toTasks(p, now), [], p, now);
    expect(h.waitLater).toEqual([]);
    expect(h.waitNow).toHaveLength(2);
  });

  it("案子照資料給的順序,先放著的排最後;各自算出等你 / AI / 卡住的件數", () => {
    expect(home.cases.map((c) => c.name)).toEqual(["案子乙", "案子甲", "案子丙"]);
    const b = home.cases[0];
    expect([b.you, b.ai, b.stuck]).toEqual([1, 0, 1]);
    expect(b.line).toBe("等你:自己決定 C");
    expect(b.keys).toEqual(["you", "st"]);
    expect(home.cases[2].hold).toBe(true);
    expect(home.cases[2].line).toBe("明年再說");
  });

  it("沒填案子的列會列出編號", () => {
    expect(home.noCase).toEqual(["7"]);
  });

  it("各家 AI:資料給的名單都會出現(沒事是空檔),卡住優先顯示", () => {
    const st = Object.fromEntries(home.agents.map((a) => [a.name, a.state]));
    expect(st).toEqual({ "AI 甲": "stuck", "AI 乙": "todo", "AI 丙": "doing" });
    expect(home.agents.find((a) => a.name === "使用者")).toBeUndefined();
    const idle = buildHome(toTasks(payload, now), [], { ...payload, agents: ["AI 丁"] }, now).agents.find((a) => a.name === "AI 丁");
    expect(idle?.state).toBe("idle");
  });

  it("卡住或 7 天以上沒更新會列出來", () => {
    expect(home.stuck.map((s) => `${s.id}:${s.why}`)).toEqual(["4:缺資料", "6:24 天沒更新", "7:15 天沒更新"]);
    expect(home.stuck.map((s) => s.kind)).toEqual(["stuck", "quiet", "quiet"]);
  });

  it("開放中的 PR 也放進「等你」", () => {
    const prs = prsToTasks([{ repo: "repo-x", title: "DEMO PR", url: "https://github.com/x/y/pull/1", at: "2026-12-24T00:00:00Z" }]);
    const h = buildHome(toTasks(payload, now), prs, payload, now);
    expect(h.waitCount).toBe(3);
    expect(h.waitLater.some((x) => x.fromPr && x.ask === "審查 PR:DEMO PR")).toBe(true);
  });
});

describe("小工具", () => {
  it("日期取離今天最近的年份", () => {
    const d = leadDay("1/3 做某事", now)!;
    expect(new Date(d * 86_400_000).toISOString().slice(0, 10)).toBe("2027-01-03");
    expect(leadDay("沒有日期", now)).toBeNull();
  });
  it("名稱超過 38 字會截短", () => {
    expect(shortName("字".repeat(50))).toHaveLength(38);
  });
  it("只允許 https 連結", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("http://example.com")).toBeNull();
  });
});

describe("首頁的 AI 在做與日期", () => {
  const now = new Date("2026-12-27T04:00:00Z");
  const home = (items: Record<string, unknown>[]) => {
    const payload = { as_of: now.toISOString(), owner: "我", agents: ["AI 甲", "AI 乙"], items } as unknown as Parameters<typeof toTasks>[0];
    return buildHome(toTasks(payload, now), [], payload, now);
  };

  it("只算 AI 手上的事:等你、先放著、卡住、完成都不算;還沒開始的排後面", () => {
    const h = home([
      { id: "1", to: "AI 甲", task: "還沒開始", status: "待辦", updated: "2026-12-27" },
      { id: "2", to: "AI 甲", task: "做到一半", status: "進行中", report: "做了一半", updated: "2026-12-26" },
      { id: "3", to: "AI 甲", task: "要你決定", status: "進行中", ask: "選一個", updated: "2026-12-26" },
      { id: "4", to: "AI 甲", task: "放著", status: "待辦", ask: "先放著:之後再說", updated: "2026-12-26" },
      { id: "5", to: "AI 甲", task: "卡住的", status: "卡住", updated: "2026-12-26" },
      { id: "6", to: "AI 甲", task: "做完了", status: "完成", updated: "2026-12-26" },
      { id: "7", to: "我", task: "自己的事", status: "進行中", updated: "2026-12-26" },
    ]);
    expect(h.doing.map((d) => [d.id, d.todo, d.progress, d.when])).toEqual([
      ["2", false, "做了一半", "昨天"],
      ["1", true, null, "今天"],
    ]);
    expect(h.idle).toEqual(["AI 乙"]);
  });

  it("沒回報就是 null,不猜進度;聊天進度列用任務名當標題", () => {
    const h = home([
      { id: "1", to: "AI 甲", task: "沒回報", status: "進行中", updated: "2026-12-27" },
      { id: "2", to: "AI 乙", task: "聊天進度:網站", status: "進行中", report: "選好版面", updated: "2026-12-20" },
    ]);
    expect(h.doing.map((d) => [d.name, d.progress])).toEqual([["沒回報", null], ["網站", "選好版面"]]);
  });

  it("dayLabel 用台北日期算", () => {
    expect(dayLabel("2026-12-27", now)).toBe("今天");
    expect(dayLabel("2026-12-27", new Date("2026-12-27T16:30:00Z"))).toBe("昨天");
    expect(dayLabel("2026-12-20", now)).toBe("7 天前");
    expect(dayLabel("", now)).toBe("");
  });
});
