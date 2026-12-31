import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("integration catalogue " + width, async ({ page }) => {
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
create("Integration Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Integrations →").click();
    await expect(page.getByText("No attempts recorded.")).toBeVisible();
    await page.getByLabel("Enable local delivery").check();
    await page.getByText("Save preferences").press("Enter");
    await expect(page.getByText("Saved Slack preferences")).toBeVisible();
    await page.getByText("Process all local queues").click();
    await expect(page.getByText("0 local attempts")).toBeVisible();
    await page.getByRole("button", { name: /^CSV/ }).click();
    await page
      .getByLabel("Approved file")
      .setInputFiles({
        name: "inventory.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "device,platform,owner,observed_at,criticality,apps\nLaptop,Unix,Agent,2026-01-01T00:00:00Z,3,Portal|Files",
        ),
      });
    await page.getByText("Import records").click();
    await expect(page.getByText("1 accepted · 0 rejected")).toBeVisible();
    await page.getByRole("button", { name: /^Slack/ }).click();
    await expect(page.getByLabel("Enable local delivery")).toBeChecked();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({
      path: "test-results/integrations-" + width + ".png",
      fullPage: true,
    });
    await page.route(
      "**/api/dashboard/integrations",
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
