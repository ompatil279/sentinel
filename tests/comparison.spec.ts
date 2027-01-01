import { test, expect } from "@playwright/test";

test("empty receipt window retains prior evidence and disables peak", async ({
  page,
}) => {
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/api/dashboard/summary?window=24h", async (route) => {
    await pending;
    await route.fulfill({
      json: {
        organization: "503ce720-ad72-4f18-a916-911ec1296060",
        name: "Empty window",
        synthetic: true,
        stored: true,
        window: "24h",
        widgets: ["Throughput"],
        as_of: "2026-01-15T00:00:00Z",
        events: 0,
        trend: Array(30).fill(0),
        comparison: Array.from({ length: 60 }, (_, i) =>
          i === 29 ? [0, 0, 4] : [0, 0, 0],
        ),
        posture: 0,
        risk: 0,
        incidents: 0,
        sla: 0,
        endpoints: 0,
        monitored: 0,
        sources: {},
      },
    });
  });
  await page.goto("/dashboard");
  await expect(page.getByText("Loading dashboard…")).toBeVisible();
  resume();
  await expect(
    page.getByText("No matching events in this period."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Peak" })).toBeDisabled();
  await expect(page.locator(".reading output")).toContainText("0 vs 4");
  await expect(page.locator(".legend")).toContainText("-100%");
  await page.getByRole("button", { name: "Low", exact: true }).click();
  await expect(page.locator(".legend")).toContainText("No change");
});
