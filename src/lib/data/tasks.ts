import "server-only";
import { demoTasks } from "@/lib/demo/tasks";
import { tasksSchema } from "@/lib/import/schema";
import type { Section, TasksData } from "@/lib/types";

export type { TasksData };

type Item = { kind: string; as_of: string; payload: unknown };

/**
 * 任務表資料來源。
 * - 資料庫有任務表 → 真實資料(取資料時間最新的一份)。
 * - 沒有任務表:正式網站顯示「無資料」;預覽版 / 本機 / 測試顯示 DEMO(這次的預覽先用假資料)。
 */
export function tasksSection(items: Item[] | null, now: Date, isProduction: boolean): Section<TasksData> {
  const hit = (items ?? [])
    .filter((i) => i.kind === "tasks")
    .sort((a, b) => new Date(b.as_of).getTime() - new Date(a.as_of).getTime())[0];
  if (hit) {
    const parsed = tasksSchema.safeParse(hit.payload);
    if (parsed.success) return { isDemo: false, data: { asOf: parsed.data.as_of, payload: parsed.data } };
    return { isDemo: false, data: { asOf: null, payload: null }, error: "任務表資料格式不對,請重新同步一次" };
  }
  if (isProduction) return { isDemo: false, data: { asOf: null, payload: null } };
  const demo = demoTasks(now);
  return { isDemo: true, data: { asOf: demo.as_of, payload: demo } };
}

export const isProductionDeploy = () => process.env.VERCEL_ENV === "production";
