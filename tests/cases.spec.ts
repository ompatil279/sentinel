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
print(json.dumps({"ingest":{"organization":str(org),"records":[e.model_dump(mode="json") for e,_ in history("small",42,inventory("small")) if e.identity_id==event.identity_id]},"detection":{"provenance":"synthetic","run_id":str(event.run_id),"start":event.occurred_at.isoformat(),"end":(event.occurred_at+timedelta(minutes=1)).isoformat()}}))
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
    const launch = page.getByRole("button", { name: "Ask SAGE" });
    await launch.click();
    const panel = page.getByRole("dialog", { name: "SAGE assistant" });
    await expect(panel.getByText(/Choose a question/)).toBeVisible();
    if (width === 1440) {
      await panel.getByLabel("Panel width").press("ArrowRight");
      await expect(panel).toHaveCSS("width", "476px");
    }
    await panel.getByText("Summarize this case").click();
    await expect(
      panel.getByText(/This case links 1 distinct event\./),
    ).toBeVisible();
    await panel.locator(".cite").press("Enter");
    await expect(panel.getByText(/sign_in · S1/)).toBeVisible();
    await page.screenshot({ path: "test-results/sage-" + width + ".png" });
    await panel.getByLabel("Helpful answer", { exact: true }).click();
    await expect(
      panel.getByLabel("Helpful answer", { exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await panel.getByLabel("Answer language").selectOption("mr");
    await panel.getByLabel("Ask a question").fill("unsupported");
    await panel.getByLabel("Ask a question").press("Enter");
    await expect(panel.getByText(/पुरेसा पुरावा/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await launch.click();
    await expect(panel.locator("article")).toHaveCount(2);
    await panel.getByLabel("Close SAGE").click();
    await page.getByText("Investigation graph →").click();
    await expect(page.getByText("5 nodes · 4 links")).toBeVisible();
    const graph = page.getByRole("group", { name: "Evidence relationships" });
    await expect(
      graph.getByRole("button", { name: "Device LAPTOP-104" }),
    ).toBeVisible();
    await graph
      .getByRole("button", { name: "Account Employee-024" })
      .press("Enter");
    await page.getByText("Relationship list · 4").click();
    await expect(page.locator(".relations li")).toHaveCount(4);
    await page.screenshot({
      path: "test-results/graph-" + width + ".png",
      fullPage: true,
    });
    await launch.click();
    await panel.getByText("Summarize selection").click();
    await expect(panel.getByText(/The selection contains/)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByLabel("Zoom in").click();
    expect(
      await page
        .locator(".canvas")
        .evaluate((n) => n.scrollWidth > n.clientWidth),
    ).toBe(true);
    await page.getByLabel("Zoom out").click();
    await page.getByText("Expand activity").click();
    await expect(page.getByText(/Limited context/)).toBeVisible();
    await page.getByLabel("Find node").fill("no-matches");
    await expect(page.getByText("No matching nodes")).toBeVisible();
    await page.getByLabel("Find node").fill("");
    await page.getByLabel("Node type").selectOption("Cloud");
    await expect(
      graph.getByRole("button", { name: /Cloud/ }).first(),
    ).toBeVisible();
    await page.getByLabel("Node type").selectOption("");
    await page.getByLabel("Play timeline").click();
    await page.getByLabel("Pause timeline").click();
    await page.getByLabel("Timeline position").press("End");
    await page.getByText("Collapse", { exact: true }).click();
    await expect(page.getByText("5 nodes · 4 links")).toBeVisible();
    await page
      .getByRole("link", { name: "Investigations", exact: true })
      .click();
    await page.getByText("Identity profile").click();
    await expect(page.getByText("Outside observed hours")).toBeVisible();
    await expect(page.getByText(/27 prior events/)).toBeVisible();
    await page
      .getByRole("button", { name: "unexpected", exact: true })
      .press("Enter");
    await expect(page.getByText("Review saved.")).toBeVisible();
    expect(
      await page
        .locator(".hist small")
        .evaluateAll((nodes) =>
          nodes.every((n) => n.getBoundingClientRect().height < 20),
        ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results/behavior-" + width + ".png",
      fullPage: true,
    });
    await page.getByRole("button", { name: "LAPTOP-104" }).click();
    await expect(
      page.getByRole("heading", { name: "LAPTOP-104" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Employee-024" }).click();
    await expect(page.getByText(/27 prior events/)).toBeVisible();
    const picker = page.getByLabel("Review observation");
    await picker.selectOption({ index: 4 });
    await expect(page.getByText("Within observed pattern")).toBeVisible();
    await picker.selectOption({ index: 0 });
    await expect(
      page.getByRole("button", { name: "unexpected", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: /Employee-024/ }).click();
    await expect(page.getByText("Event timeline")).toBeVisible();
    await page.getByText("Dashboard", { exact: true }).click();
    await expect(page.locator(".Incidents b")).toHaveText("1");
    await expect(page.locator(".SLA b")).toHaveText("100%");
    await page.getByText("Behaviour profiles →").click();
    await page.getByLabel("External ID").fill("nonexistent");
    await page.getByText("Find", { exact: true }).click();
    await expect(page.getByText("No matching observations.")).toBeVisible();
    await page.route(
      "**/api/dashboard/behavior?*",
      (route) => route.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.getByLabel("External ID").fill("Employee-024");
    await page.getByLabel("External ID").press("Enter");
    await expect(
      page.getByText("Profile unavailable. Try again."),
    ).toBeVisible();
    await page.getByLabel("External ID").press("Enter");
    await expect(page.getByText("Outside observed hours")).toBeVisible();
  });
