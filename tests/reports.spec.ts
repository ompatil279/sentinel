import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("private reports " + width, async ({ page }) => {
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
create("Reporting Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Reports →").click();
    await expect(page.getByText(/No reports yet/)).toBeVisible();
    await page.getByLabel("Start (local time)").fill("2026-01-03T10:00");
    await page.getByLabel("End, exclusive").fill("2026-01-01T10:00");
    const submit = page.getByText("Create report", { exact: true });
    await submit.click();
    await expect(page.getByText("End must be after start.")).toBeVisible();
    await page.getByLabel("Template").selectOption("model");
    await submit.press("Enter");
    await expect(page.getByText(/5 records/)).toBeVisible();
    for (const fmt of ["PDF", "CSV"]) {
      const pending = page.waitForEvent("download");
      await page.getByText("Download " + fmt).click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(
        new RegExp(fmt.toLowerCase() + "$"),
      );
      expect(await file.failure()).toBeNull();
    }
    await page.getByLabel("Template").selectOption("incident");
    await page.getByLabel("Schedule once").fill("2035-01-01T12:00");
    await submit.click();
    await expect(page.getByText("queued")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({
      path: "test-results/reports-" + width + ".png",
      fullPage: true,
    });
    await page.route(
      "**/api/dashboard/reports",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.getByText("Refresh", { exact: true }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Service unavailable",
    );
    await page.getByText("Refresh", { exact: true }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  });
