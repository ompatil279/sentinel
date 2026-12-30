import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("synthetic model comparison " + width, async ({ page }) => {
    const email = randomUUID() + "@example.org",
      password = randomUUID();
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        `
import json,sys
from gateway.db import migrate
from gateway.bootstrap import create,Credentials
migrate()
create("Model Lab", Credentials.model_validate(json.load(sys.stdin)))`,
      ],
      {
        env: { ...process.env, PYTHONPATH: "services/api-gateway" },
        input: JSON.stringify({ email, password }),
      },
    );
    const csrf = (await (await page.request.get("/api/auth/challenge")).json())
      .csrf;
    expect(
      (
        await page.request.post("/api/auth/login", {
          data: { email, password },
          headers: { Origin: "http://127.0.0.1:3000", "X-CSRF-Token": csrf },
        })
      ).ok(),
    ).toBeTruthy();
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/dashboard");
    await page.getByText("Model evaluation →").click();
    const bars = page.locator(".score");
    await expect(bars).toHaveCount(5);
    await expect(bars.first()).toContainText("Logistic regression");
    await expect(bars.first()).toContainText("0.750");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: "test-results/evaluation-" + width + ".png",
      fullPage: true,
    });
    await page.getByLabel("Comparison metric").selectOption("fnr");
    await bars.filter({ hasText: "XGBoost" }).press("Enter");
    await expect(page.getByRole("heading", { name: "XGBoost" })).toBeVisible();
    await expect(page.getByText("Missed 85")).toBeVisible();
    await page.getByText("Method and software versions").click();
    await expect(page.getByText(/PyTorch 2.6/)).toBeVisible();
    const route = "**/api/dashboard/evaluation";
    await page.route(
      route,
      (r) => r.fulfill({ body: "null", contentType: "application/json" }),
      { times: 1 },
    );
    await page.reload();
    await expect(page.getByText(/rules only/)).toBeVisible();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      route,
      async (r) => {
        await gate;
        await r.fulfill({ status: 503 });
      },
      { times: 1 },
    );
    await page.reload();
    await expect(page.getByText("Loading benchmark…")).toBeVisible();
    release();
    await page.getByText("Retry").click();
    await expect(bars).toHaveCount(5);
  });
