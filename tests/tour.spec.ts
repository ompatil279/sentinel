import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const width of [390, 1440])
  test("sample investigation " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    console.log(
      width,
      "local load ms",
      await page.evaluate(
        () =>
          (
            performance.getEntriesByType(
              "navigation",
            )[0] as PerformanceNavigationTiming
          ).loadEventEnd,
      ),
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toEqual(width);
    await page.screenshot({ path: "test-results/tour-" + width + ".png" });
    const open = page.getByRole("button", { name: "Open sample event" });
    await open.click();
    await expect(page.getByRole("dialog")).toContainText("Employee-024");
    await page.screenshot({ path: "test-results/incident-" + width + ".png" });
    await page.getByLabel("Close", { exact: true }).click();
    await expect(open).toBeFocused();
    for (const href of await page
      .locator("a")
      .evaluateAll((links) => links.map((l) => l.getAttribute("href")!))) {
      if (href.startsWith("#")) await expect(page.locator(href)).toHaveCount(1);
      else expect((await page.request.get(href)).ok()).toBeTruthy();
    }
    await page.getByText("Explore", { exact: true }).click();
    await expect(page).toHaveURL(/#tour$/);
    await page.getByRole("button", { name: /SAGE/ }).click();
    await expect(page.locator(".example")).toContainText("EVT-023");
    await page.getByRole("button", { name: /Simulation Lab/ }).click();
    const next = page.getByText("Next event");
    await next.click();
    await next.click();
    await expect(page.locator(".event")).toHaveCount(3);
    await page.getByText("Restart replay").click();
    await expect(page.locator(".event")).toHaveCount(1);
    await page.getByRole("button", { name: /Command Centre/ }).click();
    await expect(page.locator(".event")).toHaveCount(3);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
