import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
test("NovaTech portfolio walkthrough", async ({ page, browser }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  execFileSync("uv", ["run", "python", "services/api-gateway/gateway/db.py"]);
  const width = 1440;
  await page.goto("/");
  await page.getByRole("button", { name: "Open sample event" }).click();
  await expect(page.getByRole("dialog")).toContainText("Employee-024");
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByText("Launch simulation lab →").click();
  await page.getByText("Open private lab →").click();
  await page.getByLabel("Scenario").selectOption("pune");
  await page.getByRole("button", { name: "Start", exact: true }).press("Enter");
  await expect(
    page.getByText("pune-after-hours", { exact: true }),
  ).toBeVisible();
  // Approval requires named users in a separate synthetic workspace.
  await page.context().clearCookies();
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
  await page.setViewportSize({ width, height: 900 });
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

  await page.goto("/risk");
  await page.locator(".assessment summary").first().press("Enter");
  await expect(page.getByText("Risk contribution").first()).toBeVisible();
  await page.goto("/cases");
  await page.getByText("Group into case").click();
  await expect(
    page.getByText("Pune · Employee-024 · LAPTOP-104"),
  ).toBeVisible();
  const launch = page.getByRole("button", { name: "Ask SAGE" });
  await launch.click();
  const panel = page.getByRole("dialog", { name: "SAGE assistant" });
  await expect(panel.getByText(/Choose a question/)).toBeVisible();
  await panel.getByText("Summarize this case").click();
  await expect(
    panel.getByText(/This case links 1 distinct event\./),
  ).toBeVisible();
  await panel.locator(".cite").press("Enter");
  await expect(panel.getByText(/sign_in · S1/)).toBeVisible();
  await panel.getByLabel("Close SAGE").click();
  await page.getByText("Investigation graph →").click();
  await expect(page.getByText("5 nodes · 4 links")).toBeVisible();
  const graph = page.getByRole("group", { name: "Evidence relationships" });
  await expect(
    graph.getByRole("button", { name: "Device LAPTOP-104" }),
  ).toBeVisible();

  const caseId = new URL(page.url()).searchParams.get("case");
  expect(caseId).toBeTruthy();
  const reviewer = await browser.newPage({
    baseURL: "http://127.0.0.1:3000",
    viewport: { width, height: 900 },
  });
  const address = randomUUID() + "@example.org";

  const invitation = await page.request.post("/api/auth/invite", {
    data: { email: address, role: "Analyst" },
    headers,
  });
  const token = (await invitation.json()).token;
  const challenge = (
    await (await reviewer.request.get("/api/auth/challenge")).json()
  ).csrf;
  expect(
    (
      await reviewer.request.post("/api/auth/accept", {
        headers: { ...headers, "X-CSRF-Token": challenge },
        data: { email: address, password: randomUUID(), token },
      })
    ).ok(),
  ).toBeTruthy();

  await page.goto("/workflows");
  await expect(page.getByText(/No proposals/)).toBeVisible();
  await page.getByRole("combobox", { name: "Action" }).selectOption("review");
  await page
    .getByLabel("Reason or draft text")
    .fill("Review the after-hours sign-in at the Pune office.");
  await page.getByText("Save preview").press("Enter");
  await page.getByRole("button", { name: /^submit$/i }).click();
  await expect(page.getByText(/Revision 1 · pending/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /^approve$/i })).toHaveCount(0);
  await reviewer.goto("/workflows");
  await reviewer.getByText("Audit history").click();
  await expect(
    reviewer.getByRole("button", { name: /^approve$/i }),
  ).toBeVisible();
  expect(
    await reviewer.evaluate(() => document.documentElement.scrollWidth),
  ).toEqual(width);
  await reviewer.getByRole("button", { name: /^approve$/i }).click();
  await expect(reviewer.getByText(/Revision 1 · approved/i)).toBeVisible();

  await reviewer.close();
  await page.goto("/reports");
  await page.getByLabel("Template").selectOption("incident");
  await page.getByText("Create report", { exact: true }).click();
  const pending = page.waitForEvent("download");
  await page.getByText("Download PDF").click();
  const pdf = await pending;
  const path = await pdf.path();
  const text = execFileSync(
    "uv",
    [
      "run",
      "python",
      "-c",
      "import sys;from pypdf import PdfReader;print(PdfReader(sys.argv[1]).pages[0].extract_text())",
      path,
    ],
    { encoding: "utf8" },
  );
  expect(text).toContain(caseId);
  await page.screenshot({
    path: "test-results/portfolio-1440.png",
    fullPage: true,
  });
});
