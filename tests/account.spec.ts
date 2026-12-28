import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
for (const width of [390, 1440])
  test("organization lifecycle " + width, async ({ page }) => {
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
    await page.keyboard.press("Control+k");
    await page.getByText("Show 7d").click();
    await expect(page.locator(".Incidents b")).toHaveText("54");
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
