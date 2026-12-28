import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
for (const width of [1440, 390]) {
  test("live checks and keyboard at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/health");
    await expect(page.getByText("All systems operational")).toBeVisible();
    await expect(page.locator(".badge")).toHaveText(["Healthy", "Healthy"]);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: "test-results/status-" + width + ".png",
      fullPage: true,
    });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button")).toBeFocused();
    const request = page.waitForResponse("**/api/status");
    await page.keyboard.press("Enter");
    await request;
    for (const detail of await page.locator("details").all()) {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(detail.locator("p")).toBeVisible();
    }
  });
}
test("pending, invalid response and automatic recovery", async ({ page }) => {
  await page.clock.install();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/status",
    async (route) => {
      await pending;
      await route.fulfill({ json: {} });
    },
    { times: 1 },
  );
  await page.goto("/health");
  await expect(page.getByText("Checking services…")).toBeVisible();
  release();
  await expect(page.getByText("Status unavailable")).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(page.getByText("All systems operational")).toBeVisible();
});
test("gateway offline leaves readiness unknown", async ({ page }) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { api: false, database: null, ms: 10, checked: Date.now() },
    }),
  );
  await page.goto("/health");
  await expect(page.getByText("Gateway unreachable")).toBeVisible();
  await expect(page.locator(".badge")).toHaveText(["Unavailable", "Unknown"]);
});
test("isolated postgres stop and recovery", async ({ page, request }) => {
  test.skip(!process.env.TEST_PG_CTL, "Requires disposable cluster");
  const ctl = (action: string) =>
    execFileSync(process.env.TEST_PG_CTL!, [
      action,
      "-w",
      "-l",
      process.env.PGDATA + "/test.log",
    ]);
  await page.goto("/health");
  await expect(page.getByText("All systems operational")).toBeVisible();
  ctl("stop");
  try {
    expect((await request.get("http://127.0.0.1:8000/health")).status()).toBe(
      200,
    );
    expect((await request.get("http://127.0.0.1:8000/ready")).status()).toBe(
      503,
    );
    await page.getByRole("button").click();
    await expect(page.getByText("Database unavailable")).toBeVisible();
    await page.screenshot({ path: "test-results/outage.png" });
  } finally {
    ctl("restart");
  }
  await page.getByRole("button").click();
  await expect(page.getByText("All systems operational")).toBeVisible();
});
