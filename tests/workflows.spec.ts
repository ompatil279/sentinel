import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

for (const width of [390, 1440])
  test("workflow approvals " + width, async ({ page, browser }) => {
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
create("Workflow Lab", Credentials.model_validate(json.load(sys.stdin)))`,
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
    const reviewer = await browser.newPage({
      baseURL: "http://127.0.0.1:3000",
      viewport: { width, height: 900 },
    });
    const address = randomUUID() + "@example.org";
    const headers = { Origin: "http://127.0.0.1:3000", "X-CSRF-Token": csrf };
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
    const org = (await (await page.request.get("/api/auth/me")).json()).active;
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        `
import sys
from uuid import UUID
from gateway.events import tenant
from gateway.db import connect
with connect() as db,tenant(db,UUID(sys.argv[1])):
    db.execute("INSERT INTO cases(org_id,title) VALUES(%s,'Pune access review')",(sys.argv[1],))`,
        org,
      ],
      { env: { ...process.env, PYTHONPATH: "services/api-gateway" } },
    );
    await page.getByText("Approvals →").click();
    await expect(page.getByText(/No proposals/)).toBeVisible();
    await page.getByRole("combobox", { name: "Action" }).selectOption("review");
    await page
      .getByLabel("Reason or draft text")
      .fill("Review the after-hours sign-in at the Pune office.");
    await page.getByText("Save preview").press("Enter");
    await page.getByRole("button", { name: /^submit$/i }).click();
    await expect(page.getByText(/Revision 1 · pending/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /^approve$/i })).toHaveCount(
      0,
    );
    await reviewer.goto("/workflows");
    await reviewer.getByText("Audit history").click();
    await expect(
      reviewer.getByRole("button", { name: /^approve$/i }),
    ).toBeVisible();
    expect(
      await reviewer.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await reviewer.screenshot({
      path: "test-results/workflows-" + width + ".png",
      fullPage: true,
    });
    await reviewer.getByRole("button", { name: /^approve$/i }).click();
    await expect(reviewer.getByText(/Revision 1 · approved/i)).toBeVisible();
    await page.route(
      "**/api/dashboard/workflows",
      (r) => r.fulfill({ status: 503 }),
      { times: 1 },
    );
    await page.getByText("Refresh", { exact: true }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "Service unavailable",
    );
    await page.getByText("Refresh", { exact: true }).click();
    await page.getByRole("button", { name: /^execute$/i }).click();
    await expect(page.getByText(/Review requested · Pune/)).toBeVisible();
    await reviewer.close();
  });
