import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
for (const width of [390, 1440])
  test("Pune incident " + width, async ({ page }) => {
    test.setTimeout(120000);
    const email = randomUUID() + "@example.org",
      password = randomUUID();
    const fixture = JSON.parse(
      execFileSync(
        "uv",
        [
          "run",
          "python",
          "-c",
          `
import json,sys
from datetime import timedelta
from gateway.bootstrap import create,Credentials
from gateway.db import migrate,connect
from gateway.register import register
from gateway.sim import inventory,history
migrate()
data=json.load(sys.stdin)
create("NovaTech Industries",Credentials.model_validate(data))
with connect() as db:
 org=db.execute("SELECT org_id FROM memberships JOIN users ON user_id=users.id WHERE email=%s",(data["email"],)).fetchone()["org_id"]
register(org,"small")
event=next(e for e,label in history("small",42,inventory("small")) if label=="after_hours")
print(json.dumps({"ingest":{"organization":str(org),"records":[event.model_dump(mode="json")]},"detection":{"provenance":"synthetic","run_id":str(event.run_id),"start":event.occurred_at.isoformat(),"end":(event.occurred_at+timedelta(minutes=1)).isoformat()}}))
`,
        ],
        {
          env: { ...process.env, PYTHONPATH: "services/api-gateway" },
          input: JSON.stringify({ email, password }),
          encoding: "utf8",
        },
      ),
    );
    const csrf = (await (await page.request.get("/api/auth/challenge")).json())
      .csrf;
    const headers = { "X-CSRF-Token": csrf, Origin: "http://127.0.0.1:3000" };
    expect(
      (
        await page.request.post("/api/auth/login", {
          data: { email, password },
          headers,
        })
      ).ok(),
    ).toBeTruthy();
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/dashboard");
    await page.getByText("Investigations →").click();
    await expect(page.getByText("No pending alerts")).toBeVisible();
    for (const [path, data] of [
      ["ingest", fixture.ingest],
      ["detection/run", fixture.detection],
    ]) {
      expect(
        (
          await page.request.post("/api/dashboard/" + path, { data, headers })
        ).ok(),
      ).toBeTruthy();
    }
    await page.reload();
    await page.getByText("Group into case").click();
    await expect(
      page.getByText("Pune · Employee-024 · LAPTOP-104"),
    ).toBeVisible();
    await page.getByLabel("Assigned investigator").selectOption({ index: 1 });
    await expect(page.getByText("Resolve case")).toBeVisible();
    await page
      .getByLabel("Comment or root cause")
      .fill("Reviewed the after-hours sign-in with the device owner.");
    await page.getByText("Add comment").press("Enter");
    await expect(page.getByText("comment", { exact: true })).toBeVisible();
    await page.getByLabel("Attach pre-redacted").setInputFiles({
      name: "review.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Approved shift change"),
    });
    await expect(page.getByText("Download text")).toBeVisible();
    await page.screenshot({
      path: "test-results/cases-" + width + ".png",
      fullPage: true,
    });
    const file = page.waitForEvent("download");
    await page.getByText("Download text").click();
    expect((await file).suggestedFilename()).toMatch(/\.txt$/);
    await expect(page.getByText("download", { exact: true })).toBeVisible();
    await page
      .getByLabel("Comment or root cause")
      .fill("Scheduled support shift");
    await page.getByLabel("Corrective action").fill("Record shift exception");
    await page.getByText("Resolve case").click();
    await page
      .getByLabel("Reason to reopen")
      .fill("Additional review requested");
    await page.getByText("Reopen case").click();
    await expect(page.getByText("reopen", { exact: true })).toBeVisible();
    await expect(page.getByText("Cases · 1")).toBeVisible();
    await page.getByText("Dashboard", { exact: true }).click();
    await expect(page.locator(".Incidents b")).toHaveText("1");
    await expect(page.locator(".SLA b")).toHaveText("100%");
  });
