import type { TasksPayload } from "@/lib/tasks/derive";

/**
 * ⚠️ DEMO 任務表:案子、任務、AI 名稱全部是虛構的,只用來看版面。畫面上一律標示「DEMO」。
 * 日期依「現在」推算,讓「等你 / 還沒到日子 / 很久沒動」都有東西可以看。
 */
export function demoTasks(now: Date = new Date()): TasksPayload {
  const day = (offset: number) => new Date(now.getTime() + 8 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
  const md = (offset: number) => {
    const d = new Date(now.getTime() + 8 * 3_600_000 + offset * 86_400_000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  };
  return {
    as_of: new Date(now.getTime() - 40 * 60_000).toISOString(),
    owner: "我",
    case_order: ["DEMO 網站", "DEMO 回測", "DEMO 影片"],
    agents: ["AI 甲", "AI 乙", "AI 丙", "AI 丁"],
    items: [
      { id: "101", to: "AI 甲", task: "DEMO:首頁改版", priority: "高", status: "完成", updated: day(0), cases: ["DEMO 網站"], ask: "看首頁預覽,決定要不要上線", url: "https://example.com/demo-preview" },
      { id: "102", to: "我", task: "DEMO:決定回測要用哪段期間", priority: "高", status: "待辦", updated: day(-1), cases: ["DEMO 回測"] },
      { id: "103", to: "AI 乙", task: "DEMO:跑第二輪回測", status: "進行中", updated: day(-1), cases: ["DEMO 回測"] },
      { id: "104", to: "AI 丙", task: "DEMO:剪第一支影片", status: "卡住", report: "DEMO:素材還沒到", updated: day(-2), cases: ["DEMO 影片"] },
      { id: "105", to: "AI 甲", task: "DEMO:手機版字太小", status: "完成", priority: "中", updated: day(-1), cases: ["DEMO 網站"], ask: "用手機打開確認字的大小" },
      { id: "106", to: "AI 乙", task: "DEMO:整理年度報告", status: "完成", updated: day(-3), cases: ["DEMO 回測"], ask: `${md(5)} 決定報告要不要公開` },
      { id: "107", to: "AI 丁", task: "DEMO:研究新工具", status: "待辦", updated: day(-12), cases: ["DEMO 研究"], ask: "先放著:等網站上線後再看" },
      { id: "108", to: "AI 乙", task: "交給 AI 丁:修正上傳程式的小問題", status: "進行中", updated: day(-9) },
      { id: "109", to: "AI 甲", task: "聊天進度:DEMO 網站", report: "DEMO:確定首頁先做等你區", status: "完成", updated: day(0), cases: ["DEMO 網站"] },
    ],
  };
}
