import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
for (const width of [390, 1440])
  test("lab journey " + width, async ({ page }) => {
    test.setTimeout(90000);
    execFileSync("uv", ["run", "python", "-m", "gateway.db"], {
      env: { ...process.env, PYTHONPATH: "services/api-gateway" },
    });
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/");
    await page.getByText("Launch simulation lab →").click();
    await page.getByText("Open private lab →").click();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Scenario").selectOption("account");
    await button("Start").click();
    await button("Pause").click();
    await expect(page.getByText("Paused", { exact: true })).toBeVisible();
    await page.getByLabel("Speed").selectOption("4");
    await button("Resume").click();
    await expect(page.getByText("sign-in-burst", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    await button("Reset").click();
    await button("Clear lab").click();
    await expect(
      page.getByText("Choose a scenario", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Scenario").selectOption("pune");
    await button("Start").press("Enter");
    await expect(
      page.getByText("pune-after-hours", { exact: true }),
    ).toBeVisible();
    await button("Replay").click();
    await expect(page.getByText("Run 3 of 30", { exact: false })).toBeVisible();
    await expect(button("Investigate →")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({
      path: "test-results/lab-" + width + ".png",
      fullPage: true,
    });
    await button("Investigate →").click();
    await button("Ask SAGE").click();
    const panel = page.getByRole("dialog", { name: "SAGE assistant" });
    await panel.getByText("Summarize this case").click();
    await expect(
      panel.getByText(/This case links 1 distinct event\./),
    ).toBeVisible();
    await panel.getByLabel("Close SAGE").click();
    await page.getByText("Investigation graph →").click();
    await expect(
      page
        .getByRole("group", { name: "Evidence relationships" })
        .getByRole("button", { name: "Device LAPTOP-104" }),
    ).toBeVisible();
    await page.route(
      "**/api/dashboard/lab",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.goto("/lab");
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Service unavailable",
    );
    await button("Retry").click();
    await expect(page.getByText("View case →")).toBeVisible();
  });
