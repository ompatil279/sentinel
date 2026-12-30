import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("cloud audit " + width, async ({ page }) => {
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
create("Cloud Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Cloud audit →").click();
    await expect(page.getByText("No matching cloud events")).toBeVisible();
    const toggle = page.getByText("Import approved CloudTrail JSON");
    await toggle.click();
    await page.getByLabel("Account ID").fill("000000000001");
    await page.getByLabel("Account alias").fill("finance");
    await page.getByLabel("Expected regions").fill("ap-south-1");
    await page
      .getByLabel("CloudTrail file")
      .setInputFiles("tests/fixtures/cloudtrail.json");
    const send = page.getByRole("button", { name: "Import JSON" });
    await send.click();
    await expect(
      page.getByText("2 imported · 0 duplicates · 0 rejected"),
    ).toBeVisible();
    await send.click();
    await expect(
      page.getByText("0 imported · 2 duplicates · 0 rejected"),
    ).toBeVisible();
    await toggle.click();
    await page.getByRole("button", { name: /^Unusual region/ }).click();
    await expect(page.locator(".fleetRow")).toHaveCount(1);
    await page.getByRole("button", { name: /^All/ }).click();
    await page.getByRole("button", { name: /^UpdateRole/ }).press("Enter");
    await expect(page.getByText("Approval · Unknown")).toBeVisible();
    await expect(
      page.getByText("Outside expected regions", { exact: false }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: "test-results/cloud-" + width + ".png",
      fullPage: true,
    });
    await page.getByText(/View history/).click();
    await expect(
      page.getByRole("heading", { name: "Resource history · 2" }),
    ).toBeVisible();
    await page.getByText("GetRole").click();
    await expect(page.getByRole("link", { name: /Identity/ })).toHaveAttribute(
      "href",
      /behavior.*aws-/,
    );
    await page.route(
      "**/api/dashboard/cloud?*",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.getByText("Refresh", { exact: true }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Service unavailable",
    );
    await page.getByText("Refresh", { exact: true }).click();
    await expect(page.locator(".fleetRow")).toHaveCount(2);
  });
