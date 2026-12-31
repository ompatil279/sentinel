import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("internal register " + width, async ({ page }) => {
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
create("Compliance Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Internal compliance →").click();
    await expect(page.getByText("No frameworks registered")).toBeVisible();
    await page.getByText("Add framework version").click();
    await page.getByLabel("Framework name").fill("Operations baseline");
    await page
      .getByLabel("Controls, one per line")
      .fill(
        "Access reviews\nBackup testing\nChange approval\nData retention\nEndpoint ownership",
      );
    await page.getByText("Create version").click();
    await page.getByRole("button", { name: /Access reviews/ }).press("Enter");
    await page.getByLabel("Review date").fill("2025-01-01");
    await page
      .getByLabel("Findings and remediation")
      .fill("Schedule a quarterly access review.");
    await page.getByText("Save assessment").click();
    await expect(page.getByText("Recent assessments")).toBeVisible();
    await page.getByRole("button", { name: /Backup testing/ }).click();
    await page.getByLabel("Verdict").selectOption("Exception");
    await page.getByLabel("Review date").fill("2035-01-01");
    await page.getByLabel("Exception through").fill("2035-01-01");
    await page
      .getByLabel("Findings and remediation")
      .fill("Approved maintenance window.");
    await page.getByText("Save assessment").click();
    await expect(page.getByText("Recent assessments")).toBeVisible();
    await page.getByText("Retention settings").click();
    await page.getByLabel("Event days").fill("90");
    await page.getByLabel("Evidence days").fill("365");
    await page.getByText("Save targets").click();
    await expect(page.getByText(/Events · 90 days/)).toBeVisible();
    await page.getByText("Retention settings").click();
    await page.getByText("Audit search").click();
    await page.getByLabel("Action or actor").fill("governance.retention");
    await page.getByText("Search audit").click();
    await expect(page.getByText(/governance.assessment/)).toHaveCount(0);
    await expect(page.getByText(/governance.retention/)).toBeVisible();
    await page.getByText("Audit search").click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({
      path: "test-results/governance-" + width + ".png",
      fullPage: true,
    });
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        `
import sys
from gateway.db import connect
with connect() as db:
    db.execute("UPDATE memberships SET role='Auditor' WHERE user_id=(SELECT id FROM users WHERE email=%s)",(sys.argv[1],))`,
        email,
      ],
      { env: { ...process.env, PYTHONPATH: "services/api-gateway" } },
    );
    await page.route(
      "**/api/dashboard/governance",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.reload();
    await page.getByText("Retry").click();
    await expect(
      page.getByText(/Internal assessment · Read only/),
    ).toBeVisible();
    await page.getByRole("button", { name: /Access reviews/ }).click();
    await expect(page.getByText(/Action · Schedule/)).toBeVisible();
    await expect(page.getByText("Save assessment")).toHaveCount(0);
    await expect(page.getByText("Add framework version")).toHaveCount(0);
  });
