import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("operations " + width, async ({ page }) => {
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
create("NovaTech", Credentials.model_validate(json.load(sys.stdin)))`,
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
    await page.getByText("Service operations →").click();
    await expect(
      page.getByText("No events received in this window."),
    ).toBeVisible();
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
    const fresh = (await (await page.request.get("/api/auth/challenge")).json())
      .csrf;
    const ingest = await page.request.post("/api/dashboard/ingest", {
      data: { organization: org, records },
      headers: { "X-CSRF-Token": fresh, Origin: "http://127.0.0.1:3000" },
    });
    expect((await ingest.json()).accepted).toHaveLength(80);
    expect(runFixture("print(drain(org))").trim()).toBe("80");
    expect(runFixture("print(drain(org))").trim()).toBe("0");

    // Spread the synthetic intake over the chart window in this disposable org.
    runFixture(`
from gateway.db import connect
with connect() as db:
    db.execute("""WITH sample AS (
        SELECT event_id, row_number() OVER(ORDER BY event_id) n
        FROM event_outbox WHERE org_id=%s)
        UPDATE event_outbox o SET created_at=now()-interval '1 hour' *
        (CASE WHEN n<=48 THEN mod(n,12) ELSE mod(n,7) END)
        FROM sample WHERE o.org_id=%s AND o.event_id=sample.event_id""",(org,org))`);
    const refresh = page.getByRole("button", { name: "Refresh" });
    await refresh.press("Enter");
    await expect(page.getByText("80", { exact: true }).first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({
      path: "test-results/ops-" + width + ".png",
      fullPage: true,
    });
    await page.route(
      "**/api/dashboard/operations",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await refresh.click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Service unavailable",
    );
    await refresh.click();
    await expect(page.getByText("80", { exact: true }).first()).toBeVisible();
  });
