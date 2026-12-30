import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("endpoint reconciliation " + width, async ({ page }) => {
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
create("Endpoint Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Endpoint inventory →").click();
    await expect(page.getByText("No matching devices")).toBeVisible();
    await page.getByText("Import approved inventory").click();
    const upload = page.getByLabel("Inventory and heartbeat JSON");
    const stamp = (minutes: number) =>
      new Date(Date.now() - minutes * 60000).toISOString();
    const inventory = [
      "LAPTOP-104",
      "DESKTOP-281",
      "LAPTOP-109",
      "DESKTOP-338",
      "LAPTOP-121",
    ].map((device, i) => ({
      device,
      owner: "Employee-0" + (24 + i),
      observed_at: stamp(70),
      platform: i % 2 ? "Ubuntu" : "Windows 11",
      criticality: i + 1,
      apps: ["Portal", "Analytics"],
    }));
    const batch = {
      source: "Demo MDM",
      inventory,
      heartbeats: inventory.slice(0, 4).map((d, i) => ({
        device: d.device,
        observed_at: stamp(i === 0 ? 12 : 1),
      })),
    };
    const send = async (input: object) => {
      await upload.setInputFiles({
        name: "inventory.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(input)),
      });
      await page.getByRole("button", { name: "Import JSON" }).click();
    };
    await send(batch);
    await expect(
      page.getByText("5 inventory updates · 4 new heartbeats"),
    ).toBeVisible();
    await send(batch);
    await expect(
      page.getByText("0 inventory updates · 0 new heartbeats"),
    ).toBeVisible();
    await page.getByText("Import approved inventory").click();
    await page.getByRole("button", { name: /^Stale/ }).click();
    await expect(page.locator(".fleetRow")).toHaveCount(1);
    await page.getByRole("button", { name: /^All/ }).click();
    await page
      .locator(".fleetRow")
      .filter({ hasText: "LAPTOP-104" })
      .press("Enter");
    await expect(page.getByText("Analytics · Portal")).toBeVisible();
    await page.screenshot({
      path: "test-results/endpoints-" + width + ".png",
      fullPage: true,
    });
    await page.getByText("Import approved inventory").click();
    await send({
      source: batch.source,
      heartbeats: [{ device: "LAPTOP-104", observed_at: stamp(1) }],
    });
    await expect(
      page.getByText("0 inventory updates · 1 new heartbeats"),
    ).toBeVisible();
    await page.getByLabel("Filter devices").fill("Employee-024");
    await expect(page.locator(".fleetRow")).toHaveCount(1);
    await expect(page.locator(".fleetRow")).toContainText("Online");
    await page.route(
      "**/api/dashboard/endpoints",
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
