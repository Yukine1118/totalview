import type { z } from "zod";
import type { tasksSchema } from "@/lib/import/schema";

/**
 * 首頁任務區的判斷邏輯(從「作戰室首頁草圖」搬過來,純函式,有單元測試)。
 * 輸入是任務表原文;案子順序、AI 名單、使用者名字都來自資料,程式裡不寫死任何案子或任務。
 */

export type TasksPayload = z.infer<typeof tasksSchema>;

export type Task = {
  id: string;
  to: string;
  task: string;
  priority: string;
  status: string;
  report: string;
  url: string;
  updated: string; // YYYY-MM-DD 或空字串
  ask: string; // 要你做什麼
  cases: string[];
  /** 「聊天進度:」開頭的同步列 */
  sync: boolean;
  /** 顯示用的短名稱 */
  name: string;
  /** 實際負責的 AI(「交給 X:」開頭時是 X) */
  who: string;
  hold: boolean; // 先放著
  soon: boolean; // 還沒到日子
  wait: boolean; // 等你
  open: boolean; // 未完成
  ai: boolean; // AI 在做
  stuck: boolean; // 卡住
  /** 來自 GitHub 開放中的 PR(不是任務表) */
  fromPr?: boolean;
};

export type CaseRow = {
  name: string;
  you: number;
  ai: number;
  stuck: number;
  hold: boolean;
  /** 案子下方那一行:等你 / 進行中 / 最近完成 */
  line: string;
  items: { label: string; text: string; meta: string }[];
  more: number;
  /** 篩選用 */
  keys: ("you" | "ai" | "st" | "hold")[];
};

export type AgentCard = {
  name: string;
  state: "stuck" | "doing" | "todo" | "idle";
  open: { status: string; name: string }[];
  lastDone: string | null;
};

/** stuck = 標「卡住」;quiet = 沒標卡住,但 7 天以上沒更新 */
export type StuckItem = { kind: "stuck" | "quiet"; name: string; why: string; who: string; id: string };

export type DoingItem = {
  id: string;
  name: string;
  who: string;
  /** 還沒開始(待辦) */
  todo: boolean;
  /** 做到哪:任務表的「一句回報」;沒寫就是 null(畫面顯示無資料) */
  progress: string | null;
  when: string;
};

export type HomeTasks = {
  waitNow: Task[];
  waitLater: Task[];
  waitCount: number;
  soon: Task[];
  cases: CaseRow[];
  noCase: string[];
  agents: AgentCard[];
  stuck: StuckItem[];
  doing: DoingItem[];
  /** 手上沒有任何未完成任務的 AI */
  idle: string[];
};

export type OpenPr = { repo: string; title: string; url?: string; at: string };

const DAY = 86_400_000;
const TPE = 8 * 3_600_000;

/** 台北時間的「今天 00:00」,以 UTC 毫秒表示的「日序號」 */
function taipeiDay(d: Date): number {
  return Math.floor((d.getTime() + TPE) / DAY);
}

function ymdDay(s: string): number | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s || "");
  return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : null;
}

/** 「要你做什麼」開頭的 M/D 日期 → 日序號(取離今天最近的那一年) */
export function leadDay(ask: string, now: Date): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})(?!\d)/.exec(ask);
  if (!m) return null;
  const today = taipeiDay(now);
  const y = new Date(today * DAY).getUTCFullYear();
  const days = [y - 1, y, y + 1].map((q) => Math.floor(Date.UTC(q, +m[1] - 1, +m[2]) / DAY));
  return days.sort((a, b) => Math.abs(a - today) - Math.abs(b - today))[0];
}

export function md(updated: string): string {
  const m = /^\d{4}-(\d{1,2})-(\d{1,2})/.exec(updated || "");
  return m ? `${+m[1]}/${+m[2]}` : "";
}

/** 今天 / 昨天 / N 天前;沒有日期回空字串 */
export function dayLabel(updated: string, now: Date): string {
  const d = ymdDay(updated);
  if (d === null) return "";
  const n = taipeiDay(now) - d;
  return n <= 0 ? "今天" : n === 1 ? "昨天" : `${n} 天前`;
}

const HANDOFF = /^交給\s*([^:：\s]+(?:\s[^:：\s]+)?)\s*[:：]\s*/;

export function shortName(s: string): string {
  const t = String(s).replace(HANDOFF, "").split(/[。；（(]/)[0];
  return t.length > 38 ? `${t.slice(0, 37)}…` : t;
}

export function toTasks(payload: TasksPayload, now: Date): Task[] {
  const owner = payload.owner ?? "Yukine";
  const today = taipeiDay(now);
  return payload.items
    .filter((r) => r.task.trim())
    .map((r) => {
      const ask = (r.ask ?? "").trim();
      const status = (r.status ?? "").trim();
      const to = (r.to ?? "").trim();
      const report = (r.report ?? "").trim();
      const sync = /^聊天進度[:：]/.test(r.task);
      const handoff = HANDOFF.exec(r.task);
      const hold = /^先放著/.test(ask);
      const d = hold ? null : leadDay(ask, now);
      const soon = d !== null && d > today;
      const open = !!status && status !== "完成";
      const wait = (!!ask && !hold && !soon) || (!ask && to === owner && open);
      const stuck = status === "卡住";
      return {
        id: r.id,
        to,
        task: r.task,
        priority: (r.priority ?? "").trim(),
        status,
        report,
        url: (r.url ?? "").trim(),
        updated: (r.updated ?? "").trim(),
        ask,
        cases: (r.cases ?? []).map((c) => c.trim()).filter(Boolean),
        sync,
        name: shortName((sync && report) || r.task),
        who: handoff ? handoff[1] : to,
        hold,
        soon,
        wait,
        open,
        ai: open && to !== owner && !stuck && !(sync && wait),
        stuck,
      };
    });
}

/** GitHub 開放中的 PR 也是在等使用者點頭 → 放進「等你」 */
export function prsToTasks(prs: OpenPr[]): Task[] {
  return prs.map((p, i) => ({
    id: `PR${i + 1}`,
    to: "",
    task: `${p.repo}:${p.title}`,
    priority: "中",
    status: "等審查",
    report: "",
    url: p.url ?? "",
    updated: p.at.slice(0, 10),
    ask: `審查 PR:${p.title}`,
    cases: ["GitHub PR"],
    sync: false,
    name: shortName(p.title),
    who: "",
    hold: false,
    soon: false,
    wait: true,
    open: true,
    ai: false,
    stuck: false,
    fromPr: true,
  }));
}

const rank = (t: Task) => ({ 高: 0, 中: 1, 低: 2 })[t.priority as "高" | "中" | "低"] ?? 1;
const byUpdated = (a: Task, b: Task) => b.updated.localeCompare(a.updated) || Number(b.id) - Number(a.id);

export function askText(t: Task): string {
  return t.ask || t.name;
}

export function buildHome(tasks: Task[], prs: Task[], payload: Pick<TasksPayload, "case_order" | "agents" | "owner">, now: Date): HomeTasks {
  const owner = payload.owner ?? "Yukine";
  const order = payload.case_order ?? [];
  const all = [...tasks, ...prs];

  // 等你:高優先先做;沒有高優先時全部都在第一區
  const waiting = all.filter((t) => t.wait).sort((a, b) => rank(a) - rank(b) || byUpdated(a, b));
  let waitNow = waiting.filter((t) => t.priority === "高");
  let waitLater = waiting.filter((t) => t.priority !== "高");
  if (!waitNow.length) {
    waitNow = waitLater;
    waitLater = [];
  }

  // 每個案子
  const names = [...new Set(tasks.flatMap((t) => t.cases))];
  const rows = names.map((name) => {
    const r = tasks.filter((t) => t.cases.includes(name));
    const you = r.filter((t) => t.wait).length;
    const ai = r.filter((t) => t.ai).length;
    const st = r.filter((t) => t.stuck).length;
    // 案子裡只剩「先放著」的事(本身不算在進行中)、沒有等你也沒有其他進行中 → 整個案子先放著
    const hold = r.some((t) => t.hold) && !r.some((t) => t.wait || (t.open && !t.sync && !t.hold));
    const sorted = [...r].sort((x, y) => Number(y.wait) - Number(x.wait) || Number(y.open) - Number(x.open) || byUpdated(x, y));
    const doing = sorted.find((t) => t.ai || t.stuck);
    const done = r.filter((t) => t.status === "完成").sort(byUpdated)[0];
    const w = sorted.find((t) => t.wait);
    const line = hold
      ? r.find((t) => t.hold)!.ask.replace(/^先放著[:：]?\s*/, "")
      : w
        ? `等你:${askText(w)}`
        : doing
          ? `${doing.status}:${doing.name}`
          : done
            ? `最近完成:${done.name}`
            : sorted[0].name;
    const label = (t: Task) => (t.wait ? "等你" : t.hold ? "先放著" : t.status || "未分類");
    const keys = (
      [you && "you", ai && "ai", st && "st", hold && "hold"].filter(Boolean) as CaseRow["keys"]
    );
    return {
      name,
      you,
      ai,
      stuck: st,
      hold,
      line,
      items: sorted.slice(0, 8).map((t) => ({
        label: label(t),
        text: t.wait && t.ask ? t.ask : t.name,
        meta: [`編號 ${t.id}`, t.who, md(t.updated) && `${md(t.updated)} 更新`].filter(Boolean).join(","),
      })),
      more: Math.max(0, sorted.length - 8),
      keys,
    } satisfies CaseRow;
  });
  const pos = (c: CaseRow) => (c.hold ? 999 : order.includes(c.name) ? order.indexOf(c.name) : 500);
  rows.sort((x, y) => pos(x) - pos(y) || y.you - x.you || y.ai - x.ai);

  // 各家 AI
  const whoList = [...new Set([...(payload.agents ?? []), ...tasks.filter((t) => !t.sync).map((t) => t.who)])].filter(
    (w) => w && w !== owner,
  );
  const agents: AgentCard[] = whoList.map((name) => {
    const r = tasks.filter((t) => t.who === name && !t.sync);
    const open = r.filter((t) => t.open);
    const done = r.filter((t) => t.status === "完成").sort(byUpdated)[0];
    const state: AgentCard["state"] = open.some((t) => t.stuck)
      ? "stuck"
      : open.some((t) => t.status === "進行中")
        ? "doing"
        : open.length
          ? "todo"
          : "idle";
    return {
      name,
      state,
      open: open.map((t) => ({ status: t.status, name: t.name })),
      lastDone: done ? `${md(done.updated)} ${done.name}`.trim() : null,
    };
  });

  // 卡住或很久沒動(7 天)
  const today = taipeiDay(now);
  const age = (t: Task) => {
    const d = ymdDay(t.updated);
    return d === null ? 0 : today - d;
  };
  const stuck: StuckItem[] = tasks
    .filter((t) => t.stuck || (t.open && age(t) >= 7))
    .map((t) => ({
      kind: t.stuck ? ("stuck" as const) : ("quiet" as const),
      name: t.name,
      why: t.stuck ? t.report || "沒寫原因" : `${age(t)} 天沒更新`,
      who: t.who,
      id: t.id,
    }));

  // AI 在做:不含等你、先放著的;做到一半的排前面,還沒開始的排後面
  const doing: DoingItem[] = tasks
    .filter((t) => t.ai && !t.wait && !t.hold)
    .sort((a, b) => Number(a.status === "待辦") - Number(b.status === "待辦") || byUpdated(a, b))
    .map((t) => ({
      id: t.id,
      name: t.sync ? shortName(t.task.replace(/^聊天進度[:：]\s*/, "")) : t.name,
      who: t.who,
      todo: t.status === "待辦",
      progress: t.report || null,
      when: dayLabel(t.updated, now),
    }));

  return {
    waitNow,
    waitLater,
    waitCount: waiting.length,
    soon: tasks.filter((t) => t.soon),
    cases: rows,
    noCase: tasks.filter((t) => !t.cases.length).map((t) => t.id),
    agents,
    stuck,
    doing,
    idle: agents.filter((a) => a.state === "idle").map((a) => a.name),
  };
}

/** 只允許 https 連結 */
export function safeUrl(u: string): string | null {
  return /^https:\/\/\S+$/.test(u) ? u : null;
}
