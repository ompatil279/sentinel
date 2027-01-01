import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
for (const width of [390, 1440])
  test("organization lifecycle " + width, async ({ page }) => {
    test.setTimeout(60000);
    const password = randomUUID(),
      email = randomUUID() + "@example.org";
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        `
import json, sys
from gateway.bootstrap import create, Credentials
from gateway.db import migrate, connect
migrate()
data=json.load(sys.stdin)
create("NovaTech Industries",Credentials.model_validate(data))
with connect() as db:
 org=db.execute("INSERT INTO organizations(name) VALUES ('Demo Labs') RETURNING id").fetchone()
 db.execute("INSERT INTO memberships(org_id,user_id,role) SELECT %s,id,'Viewer' FROM users WHERE email=%s",(org["id"],data["email"]))
`,
      ],
      {
        env: { ...process.env, PYTHONPATH: "services/api-gateway" },
        input: JSON.stringify({ email, password }),
      },
    );
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/account");
    await expect(page.getByText("Continue")).toBeVisible();
    await page.screenshot({
      path: "test-results/login-" + width + ".png",
      fullPage: true,
    });
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByText("Continue").click();
    await expect(page.getByText("Current role · Owner")).toBeVisible();
    await page.screenshot({
      path: "test-results/owner-" + width + ".png",
      fullPage: true,
    });
    await page.getByText("Command Centre").click();
    await expect(page.locator(".widget")).toHaveCount(7);
    await page.screenshot({
      path: "test-results/dashboard-" + width + ".png",
      fullPage: true,
    });
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width);
    const chart = page.locator(".compare");
    const comparison = (
      await (await page.request.get("/api/dashboard/summary")).json()
    ).comparison as number[][];
    const high = comparison.slice(30).map((row) => row[2]);
    const distribution = page.getByRole("group", {
      name: "Severity distribution",
    });
    await expect(distribution.locator("strong").last()).toHaveText(
      high.reduce((a, b) => a + b, 0).toLocaleString("en-US"),
    );
    await chart.getByRole("button", { name: "High", exact: true }).click();
    await expect(chart.locator("b")).toHaveText(
      high.reduce((x, y) => x + y, 0).toLocaleString("en-US") + " events",
    );
    await chart.getByText("Peak").press("Enter");
    const cursor = chart.getByRole("slider");
    await expect(cursor).toHaveValue(String(high.indexOf(Math.max(...high))));
    await page.screenshot({
      path: "test-results/insights-" + width + ".png",
      fullPage: true,
    });
    await cursor.press("Home");
    await cursor.press("ArrowRight");
    await expect(cursor).toHaveValue("1");
    const toggle = chart.getByText("Previous", { exact: true });
    await toggle.click();
    await expect(chart.locator("polyline")).toHaveCount(1);
    await toggle.click();
    await expect(chart.locator("polyline")).toHaveCount(2);
    const download = page.waitForEvent("download");
    await chart.getByText("CSV", { exact: true }).click();
    const csv = await readFile(await (await download).path(), "utf8");
    const rows = csv.split("\r\n").slice(1);
    expect(rows.map((row) => row.split(",").slice(3).map(Number))).toEqual(
      comparison,
    );
    expect(rows[0]).toContain("preview,2026-01-13T00:00:00.000Z");
    const theme = page.getByLabel("Switch theme");
    await theme.click();
    await page.screenshot({
      path: "test-results/insights-light-" + width + ".png",
      fullPage: true,
    });
    await theme.click();
    await page.route(
      "**/api/dashboard/summary?window=24h",
      (r) => r.fulfill({ status: 503, json: {} }),
      { times: 1 },
    );
    await page.getByLabel("Refresh workspace").click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Cannot load",
    );
    await page.getByText("Retry", { exact: true }).click();
    await expect(chart).toBeVisible();
    await page.keyboard.press("Control+k");
    await page.getByLabel("Find a command").fill("report");
    await expect(
      page.getByRole("link", { name: "Report library" }),
    ).toHaveAttribute("href", "/reports");
    await page.getByLabel("Find a command").clear();
    await page.getByText("Show 7d").click();
    await expect(page.locator(".Incidents b")).toHaveText("0");
    const summary = await (
      await page.request.get("/api/dashboard/summary?window=7d")
    ).json();
    await expect(page.locator(".Throughput b")).toContainText(
      summary.events.toLocaleString("en-US"),
    );
    await page.getByLabel("Customize widgets", { exact: true }).first().click();
    await page.getByRole("checkbox", { name: "Posture" }).uncheck();
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.locator(".widget")).toHaveCount(6);
    await page.reload();
    await expect(page.locator(".widget")).toHaveCount(6);
    const org = (await (await page.request.get("/api/auth/me")).json()).active;
    const runFixture = (code: string) =>
      execFileSync(
        "uv",
        [
          "run",
          "python",
          "-c",
          `
from uuid import UUID
from gateway.register import register
from gateway.ingest import drain
from gateway.sim import history, inventory
import sys,json,itertools
org=UUID(sys.argv[1])
${code}`,
          org,
        ],
        { env: { ...process.env, PYTHONPATH: "services/api-gateway" } },
      ).toString();
    const records = JSON.parse(
      runFixture(
        'register(org,"small")\nprint(json.dumps([e.model_dump(mode="json") for e,_ in itertools.islice(history("small",42,inventory("small")),80)]))',
      ),
    );
    for (const row of records)
      if (row.category === "transfer")
        row.payload.destination =
          row.payload.office === "Delhi" ? "Kochi" : "Delhi";
    const csrf = (await (await page.request.get("/api/auth/challenge")).json())
      .csrf;
    const ingest = await page.request.post("/api/dashboard/ingest", {
      data: { organization: org, records },
      headers: { "X-CSRF-Token": csrf, Origin: "http://127.0.0.1:3000" },
    });
    expect((await ingest.json()).accepted).toHaveLength(80);
    expect(runFixture("print(drain(org))").trim()).toBe("80");
    expect(runFixture("print(drain(org))").trim()).toBe("0");
    await page.reload();
    await expect(page.locator(".Throughput b")).toContainText("80 events");
    await page.screenshot({
      path: "test-results/stored-" + width + ".png",
      fullPage: true,
    });
    const count = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const ws = new WebSocket("ws://127.0.0.1:3000/api/dashboard/stream");
          setTimeout(() => {
            ws.close();
            reject(new Error("Stream timeout"));
          }, 4000);
          ws.onmessage = (event) => {
            resolve(JSON.parse(event.data).events.length);
            ws.close();
          };
        }),
    );
    expect(count).toBe(80);
    const navigationStart = performance.now();
    await page.getByText("Live events", { exact: true }).click();
    await expect(page.locator(".stats strong").first()).toHaveText("80");
    await expect(page.locator(".feedrow")).toHaveCount(14);
    console.log(
      "Live feed navigation to 14 rows (ms)",
      width,
      Math.round(performance.now() - navigationStart),
    );
    await page.screenshot({
      path: "test-results/events-" + width + ".png",
      fullPage: true,
    });
    await page.getByText("Pause", { exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Paused");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByText("Event globe").click();
    await expect(page.getByLabel("Country")).toBeVisible();
    await page.getByLabel("Country").selectOption("India");
    const totals = await page
      .locator(".geo tbody td:last-child")
      .allTextContents();
    expect(totals.reduce((n, v) => n + Number(v), 0)).toBe(80);
    await expect(page.locator(".earth canvas")).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1000);
    await page.screenshot({
      path: "test-results/globe-" + width + ".png",
      fullPage: true,
    });
    await page.getByLabel("Minimum severity").selectOption("2");
    await expect(page.getByText("No mapped events")).toBeVisible();
    await page.getByLabel("Minimum severity").selectOption("0");
    await page.getByText("Play timeline").click();
    await page.getByText("Pause playback").click();
    await expect(page.getByText("Play timeline")).toBeVisible();
    await page
      .locator(".earth canvas")
      .evaluate((c) => c.dispatchEvent(new Event("webglcontextlost")));
    await expect(page.getByText(/3D view unavailable/)).toBeVisible();
    await expect(page.getByLabel("Office totals")).toBeVisible();
    await page.getByText("Back to feed").click();
    await expect(page.locator(".earth canvas")).toHaveCount(0);
    const later = JSON.parse(
      runFixture(
        'print(json.dumps([e.model_dump(mode="json") for e,_ in itertools.islice(history("small",42,inventory("small")),78,90)]))',
      ),
    );
    const replay = await page.request.post("/api/dashboard/ingest", {
      data: { organization: org, records: later },
      headers: { "X-CSRF-Token": csrf, Origin: "http://127.0.0.1:3000" },
    });
    expect((await replay.json()).duplicate).toHaveLength(2);
    expect(runFixture("print(drain(org))").trim()).toBe("10");
    await expect(page.locator(".stats strong").first()).toHaveText("80");
    await page.getByText("Resume", { exact: true }).click();
    await expect(page.locator(".stats strong").first()).toHaveText("90");
    await page.getByLabel("Category").selectOption("transfer");
    await page.locator(".feedrow").first().click();
    await expect(page.getByRole("dialog")).toContainText("transfer");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByLabel("Category")).toHaveValue("transfer");
    await expect(page.locator(".feedrow").first()).toContainText("Delayed");

    await page.getByText("Account", { exact: true }).click();
    const invited = randomUUID() + "@example.org";
    await page.getByLabel("Email").fill(invited);
    await page.getByLabel("Role").selectOption("Analyst");
    await page.getByText("Create invitation").click();
    const code = await page.getByLabel(/Private invitation/).inputValue();
    await page.getByLabel("Organization").selectOption({ label: "Demo Labs" });
    await expect(page.getByText("Current role · Viewer")).toBeVisible();
    await expect(page.getByText("Create invitation")).toHaveCount(0);
    await expect(page.getByLabel(/Private invitation/)).toHaveCount(0);
    await page.getByText("Command Centre").click();
    await expect(page.locator(".widget")).toHaveCount(7);
    await page.getByText("Live events", { exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Connected");
    await expect(page.getByLabel("Category")).toHaveValue("All");
    await expect(page.getByText("Waiting for events")).toBeVisible();
    await page.getByText("Account", { exact: true }).click();
    await page.getByText("Sign out").click();
    await page.getByText("Use an invitation").click();
    await page.getByLabel("Email").fill(invited);
    await page.getByLabel("Password").fill(randomUUID());
    await page.getByLabel("Invitation code").fill(code);
    await page.getByText("Accept invitation").click();
    await expect(page.getByText("Current role · Analyst")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Current role · Analyst")).toBeVisible();
  });
test("signed-out dashboard redirects", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/account$/);
});
