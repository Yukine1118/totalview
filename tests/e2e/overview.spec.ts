import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

test.describe("首頁(任務表 DEMO)", () => {
  test.beforeEach(async ({ context }) => {
    await loginAs(context, "Yukine1118", "424242");
  });

  test("最上面是 AI 額度,再來是「等你」,標題算出件數,而且標示 DEMO", async ({ page }) => {
    await page.goto("/");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText(/等你 \d+ 件/);
    await expect(h1).toContainText("先做這 2 件");
    await expect(page.getByRole("note")).toContainText("DEMO");
    const quota = (await page.getByTestId("quota").boundingBox())!;
    expect(quota.y).toBeLessThan((await h1.boundingBox())!.y);
    // 高優先的兩件放大,其他(含 PR)收在「還有 N 件不急」
    await expect(page.getByTestId("wait-now")).toContainText("看首頁預覽,決定要不要上線");
    await expect(page.getByTestId("wait-now")).toContainText("DEMO:決定回測要用哪段期間");
    await expect(page.getByTestId("wait-later")).toContainText("用手機打開確認字的大小");
    await expect(page.getByTestId("wait-later")).toContainText("審查 PR");
    // 任務表的資料時間
    await expect(page.getByText(/^任務表/).first()).toBeVisible();
  });

  test("手機先收起來,電腦直接攤開,都可以按", async ({ page }, info) => {
    await page.goto("/");
    const phone = info.project.name === "mobile";
    for (const [id, inner] of [
      ["wait-more", "用手機打開確認字的大小"],
      ["doing", "跑第二輪回測"],
    ]) {
      const box = page.getByTestId(id);
      const btn = box.getByRole("button").first();
      await expect(btn).toHaveAttribute("aria-expanded", String(!phone));
      await expect(box.getByText(inner)).toBeVisible({ visible: !phone });
      await btn.click();
      await expect(box.getByText(inner)).toBeVisible({ visible: phone });
    }
    // 案子和還沒到日子的事,兩種裝置都先收起來
    await expect(page.getByTestId("case-board")).toBeHidden();
    await page.getByTestId("soon").getByRole("button").click();
    await expect(page.getByTestId("soon")).toContainText("決定報告要不要公開");
  });

  test("沒選過主題時是暗色;選了會記住", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const toggle = page.getByRole("button", { name: /^主題/ });
    await expect(toggle).toHaveText("暗色");
    await toggle.click();
    await expect(toggle).toHaveText("跟隨系統");
    await page.reload();
    await expect(toggle).toHaveText("跟隨系統");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
    await toggle.click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("點開「等你」看到原文與結果連結", async ({ page }) => {
    await page.goto("/");
    const item = page.getByTestId("wait-now").locator("details").first();
    await item.locator("summary").click();
    await expect(item.getByRole("link", { name: "打開結果" })).toHaveAttribute("href", "https://example.com/demo-preview");
  });

  test("bot 閉環與 commit 清單不在首頁", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "bot 閉環" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "工作進度" })).toHaveCount(0);
  });

  test("案子可以篩選,點開看裡面每一件事", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("cases").getByRole("button", { name: /^每個案子/ }).click();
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

  test("AI 在做寫做到哪,沒回報寫無資料;卡住自己一塊", async ({ page }) => {
    await page.goto("/");
    const doing = page.getByTestId("doing");
    await expect(doing).toContainText(/AI 在做 \d+ 件/);
    await expect(doing).toContainText("做到哪:無資料");
    const stuck = page.getByTestId("stuck-list");
    await expect(stuck.getByRole("heading", { name: "卡住 1 件" })).toBeVisible();
    await expect(stuck).toContainText("DEMO:素材還沒到");
    await expect(stuck).not.toContainText("天沒更新");
    // 很久沒動的另外收在下面
    const quiet = page.getByTestId("quiet");
    await quiet.getByRole("button", { name: "很久沒動 2 件" }).click();
    await expect(quiet).toContainText("天沒更新");
  });

  test("AI 額度一個服務一格,有資料時間;過期的寫「舊資料」不顯示數字", async ({ page }) => {
    await page.goto("/");
    const q = page.getByTestId("quota");
    await expect(q.locator('[data-usage="Claude Pro"]')).toContainText("58%");
    await expect(q.locator('[data-usage="Claude Pro"]')).toContainText("3 小時前");
    await expect(q.locator('[data-usage="Gemini Pro"]')).toHaveAttribute("data-fresh", "warn");
    await expect(q.locator('[data-usage="Grok Premium"]')).toContainText("舊資料");
    await expect(q.locator('[data-usage="Grok Premium"]')).not.toContainText("%");
    await expect(q).toContainText("Antigravity 5 小時桶剩 65%");
    await expect(q).toContainText("Google AI Studio:無資料");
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
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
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
