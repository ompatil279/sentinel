import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
for (const width of [390, 1440])
  test("saved log search " + width, async ({ page }) => {
    test.setTimeout(180000);
    const password = randomUUID(),
      email = randomUUID() + "@example.org";
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        `
import json,sys
from gateway.bootstrap import create,Credentials
from gateway.db import connect,migrate
from gateway.events import tenant
migrate()
data=json.load(sys.stdin)
create("NovaTech Industries",Credentials.model_validate(data))
with connect() as db:
 org=db.execute("SELECT org_id FROM memberships JOIN users ON user_id=users.id WHERE email=%s",(data["email"],)).fetchone()["org_id"]
with connect() as db, tenant(db,org):
 db.execute("INSERT INTO sources(org_id,name) VALUES (%s,'network')",(org,))
 db.execute("INSERT INTO identities(org_id,external_id) SELECT %s,'employee-'||n FROM generate_series(1,80)n",(org,))
 db.execute("INSERT INTO assets(org_id,external_id,owner_id) SELECT org_id,replace(external_id,'employee','device'),id FROM identities")
 db.execute("""INSERT INTO events(org_id,event_id,source_id,identity_id,asset_id,occurred_at,severity,category,provenance,run_id)
 SELECT s.org_id,gen_random_uuid(),s.id,a.owner_id,a.id,now()-n*interval '1 minute',n%5,CASE WHEN n<=13 THEN 'transfer' ELSE 'request' END,'synthetic',s.org_id FROM sources s CROSS JOIN generate_series(1,80)n JOIN assets a ON a.external_id='device-'||n""")
`,
      ],
      {
        env: { ...process.env, PYTHONPATH: "services/api-gateway" },
        input: JSON.stringify({ email, password }),
      },
    );
    const csrf = (await (await page.request.get("/api/auth/challenge")).json())
      .csrf;
    const response = await page.request.post("/api/auth/login", {
      data: { email, password },
      headers: { "X-CSRF-Token": csrf, Origin: "http://127.0.0.1:3000" },
    });
    expect(response.ok()).toBeTruthy();
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/dashboard");
    await page.getByText("Explore risk factors", { exact: false }).click();
    await expect(page.locator(".assessment details")).toHaveCount(10);
    await page.getByText("Show more").click();
    await expect(page.locator(".assessment details")).toHaveCount(20);
    const first = page.locator(".assessment summary").first();
    await first.focus();
    await first.press("Enter");
    await expect(page.getByText("Risk contribution").first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: "test-results/risk-" + width + ".png",
      fullPage: true,
    });
    const filter = page.getByLabel("Filter entities");
    await filter.fill("device-17");
    await expect(page.locator(".assessment details")).toHaveCount(1);
    await filter.fill("no-such-asset");
    await expect(page.getByText("No matching entities")).toBeVisible();
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    await page.route(
      "**/api/dashboard/risk",
      async (route) => {
        await gate;
        await route.fulfill({ status: 503 });
      },
      { times: 1 },
    );
    await page.reload();
    await expect(page.getByText("Calculating scores…")).toBeVisible();
    unblock();
    await page.getByText("Retry").click();
    await expect(page.locator(".assessment details")).toHaveCount(10);
    await page.getByText("Search logs").click();
    const rows = page.locator(".logline"),
      search = page.getByLabel("Global search");
    await expect(rows).toHaveCount(50);
    await page.getByText("Load more").click();
    await expect(rows).toHaveCount(80);
    await search.fill("transfer");
    await search.press("Enter");
    await expect(rows).toHaveCount(13);
    await page.getByRole("textbox", { name: "View name" }).fill("Transfers");
    await page.getByText("Save view").click();
    await expect(page.getByText("View saved")).toBeVisible();
    await page.reload();
    await page.getByLabel("Saved views").selectOption({ label: "Transfers" });
    await expect(rows).toHaveCount(13);
    await page.screenshot({ path: "test-results/search-" + width + ".png" });
    const file = page.waitForEvent("download");
    await page.getByText("Export CSV").click();
    expect((await file).suggestedFilename()).toBe("events.csv");
    await search.fill("unknownword");
    await search.press("Enter");
    await expect(page.getByText("No matching logs")).toBeVisible();
    await page.route("**/api/dashboard/search", (route) =>
      route.fulfill({ status: 503 }),
    );
    await search.press("Enter");
    await expect(page.getByText(/Request failed/)).toBeVisible();
  });
