#!/usr/bin/env node
/**
 * 讀 Claude 訂閱額度,送到作戰室的 POST /api/ingest。給雲端排程用,說明見 docs/claude-usage.md。
 *   npm run report:claude-usage -- --dry-run   只讀、不送
 *   npm run report:claude-usage                讀完送出
 *
 * 鑰匙(只能寫 ai_usage 的 USAGE_INGEST_TOKEN)存在雲端環境的 Network secrets,由網路代理自動加上,
 * 這支程式和 AI 都看不到。若在別的地方執行,才從環境變數 USAGE_INGEST_TOKEN 讀。
 * 任何一步失敗都不送,結束碼 1。
 */
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildReport, findWindows } from "./lib.mjs";

const ENDPOINT = process.env.AIWR_ENDPOINT || "https://ai-war-room-gamma.vercel.app/api/ingest";

/** 送一句最短的話給最小的模型,只為了拿到回應附帶的額度。在空資料夾執行,不載入專案說明,省額度。 */
async function askClaude() {
  const cwd = await mkdtemp(path.join(tmpdir(), "claude-usage-"));
  const args = ["-p", "Reply with OK", "--model", "haiku", "--output-format", "stream-json", "--verbose", "--tools", "", "--no-session-persistence"];
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile("claude", args, { cwd, timeout: 120_000, maxBuffer: 10_000_000 }, (err, stdout) => {
        // 額度用完時指令會失敗,但輸出裡可能仍有額度資料,所以先看輸出。
        if (err && !stdout) reject(new Error(`claude 指令執行失敗(${err.code ?? err.signal ?? "不明"})`));
        else resolve(stdout);
      });
      child.stdin?.end();
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

async function send(report) {
  const token = process.env.USAGE_INGEST_TOKEN?.trim();
  const res = await fetch(ENDPOINT, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(report),
  });
  const text = (await res.text()).slice(0, 300);
  if (!res.ok) throw new Error(`網站回 ${res.status}:${text}`);
  return text;
}

try {
  const report = buildReport(findWindows(await askClaude()), new Date());
  const u = report.ai_usage[0];
  console.log(`每週已用 ${u.used_pct}%(重置 ${u.reset_at})`);
  if (u.used_pct_5h !== undefined) console.log(`5 小時已用 ${u.used_pct_5h}%(重置 ${u.reset_at_5h})`);
  if (process.argv.includes("--dry-run")) console.log("dry-run:沒有送出");
  else console.log(`已送出:${await send(report)}`);
} catch (e) {
  const cause = e?.cause?.message ? `(${e.cause.message})` : "";
  console.error(`沒有送出:${e?.message ?? e}${cause}`);
  process.exitCode = 1;
}
