import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

test.describe("首頁(任務表 DEMO)", () => {
  test.beforeEach(async ({ context }) => {
    await loginAs(context, "Yukine1118", "424242");
  });

  test("最上面是「等你」,標題算出件數,而且標示 DEMO", async ({ page }) => {
    await page.goto("/");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText("件事在等你");
    await expect(page.getByRole("note")).toContainText("DEMO");
    // 高優先的兩件在第一區,其他(含 PR)在「比較不急」
    await expect(page.getByTestId("wait-now")).toContainText("看首頁預覽,決定要不要上線");
    await expect(page.getByTestId("wait-now")).toContainText("DEMO:決定回測要用哪段期間");
    await expect(page.getByTestId("wait-later")).toContainText("用手機打開確認字的大小");
    await expect(page.getByTestId("wait-later")).toContainText("審查 PR");
    // 任務表的資料時間
    await expect(page.getByText(/^任務表/).first()).toBeVisible();
  });

  test("點開「等你」看到原文與結果連結", async ({ page }) => {
    await page.goto("/");
    const item = page.getByTestId("wait-now").locator("details").first();
    await item.locator("summary").click();
    await expect(item.getByRole("link", { name: "打開結果" })).toHaveAttribute("href", "https://example.com/demo-preview");
  });

  test("各區塊都在:還沒到日子、案子、各家 AI、卡住、AI 額度", async ({ page }) => {
    await page.goto("/");
    for (const h of ["還沒到日子", "每個案子,球在誰手上", "各家 AI 手上的事", "卡住或很久沒動", "AI 額度"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
    // bot 閉環與 commit 清單已移出首頁
    await expect(page.getByRole("heading", { name: "bot 閉環" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "工作進度" })).toHaveCount(0);
  });

  test("案子可以篩選,點開看裡面每一件事", async ({ page }) => {
    await page.goto("/");
    const board = page.getByTestId("case-board");
    await expect(board.locator("[data-case]")).toHaveCount(4);
    await page.getByRole("button", { name: "卡住" }).click();
    await expect(board.locator("[data-case]")).toHaveCount(1);
    await expect(board.locator('[data-case="DEMO 影片"]')).toBeVisible();
    await page.getByRole("button", { name: "先放著" }).click();
    await expect(board.locator('[data-case="DEMO 研究"]')).toBeVisible();
    await page.getByRole("button", { name: "全部" }).click();
    const site = board.locator('[data-case="DEMO 網站"]');
    await site.locator("summary").click();
    await expect(site).toContainText("編號 101");
  });

  test("各家 AI 與卡住清單", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-agent="AI 丙"]')).toContainText("卡住");
    await expect(page.locator('[data-agent="AI 丁"]')).toContainText("在做");
    await expect(page.getByTestId("stuck-list")).toContainText("天沒更新");
  });

  test("AI 額度縮小成一行一個;過期的寫「舊資料」不顯示數字", async ({ page }) => {
    await page.goto("/");
    const u = page.getByTestId("usage-compact");
    for (const s of ["Claude Pro", "Gemini Pro", "Antigravity", "Grok Premium", "Google AI Studio"]) {
      await expect(u.locator(`[data-usage="${s}"]`)).toBeVisible();
    }
    await expect(u.locator('[data-usage="Grok Premium"]')).toContainText("舊資料");
    await expect(u.locator('[data-usage="Grok Premium"]')).not.toContainText("剩 5%");
    await expect(u.locator('[data-usage="Claude Pro"]')).toContainText("剩 58%");
    await expect(u.locator('[data-usage="Antigravity"]')).toContainText("5 小時桶");
  });

  test("有 bot 停住時首頁提醒,連到模擬部位頁", async ({ page }) => {
    await page.goto("/");
    const alert = page.getByRole("alert").filter({ hasText: "有 bot 停住了" });
    await expect(alert).toContainText("程式交易");
    await alert.getByRole("link", { name: "看 bot 閉環" }).click();
    await expect(page).toHaveURL(/\/portfolio\/paper#bots$/);
    await expect(page.locator('[data-bot="程式交易"] [data-fresh="stale"]')).toBeVisible();
  });

  test("手機版沒有橫向捲動", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile");
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("截圖:亮色與暗色", async ({ page }, info) => {
    await page.goto("/");
    await page.screenshot({ path: `screenshots/home-tasks-${info.project.name}-light.png`, fullPage: true });
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await page.screenshot({ path: `screenshots/home-tasks-${info.project.name}-dark.png`, fullPage: true });
  });
});

test.describe("完整 AI 額度卡片(移到手動更新頁)", () => {
  test.beforeEach(async ({ context }) => {
    await loginAs(context, "Yukine1118", "424242");
  });

  test("五個服務卡片,含自動/手動、5 小時桶與過期標示", async ({ page }) => {
    await page.goto("/import/usage");
    for (const s of ["Claude Pro", "Gemini Pro", "Antigravity", "Grok Premium", "Google AI Studio"]) {
      await expect(page.locator(`[data-service="${s}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-service="Antigravity"] [data-bucket="5h"]')).toContainText("5 小時桶");
    await expect(page.locator('[data-service="Google AI Studio"]')).toContainText("無資料");
    await expect(page.locator('[data-service="Grok Premium"] [data-fresh="stale"]')).toContainText("資料過期");
    await expect(page.locator('[data-service="Gemini Pro"] [data-fresh="warn"]')).toContainText("即將過期");
  });
});
