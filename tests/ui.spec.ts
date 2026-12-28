import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const width of [390, 1440])
  test("preview theme, contrast and keyboard " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/preview");
    await page.waitForLoadState("networkidle");
    for (const mode of ["dark", "light"]) {
      await expect(page.locator(".level")).toHaveText([
        "Critical",
        "High",
        "Medium",
        "Low",
      ]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.screenshot({
        path: "test-results/ui-" + width + "-" + mode + ".png",
        fullPage: true,
      });
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        result.violations.map((v) => [
          v.id,
          v.nodes.map((n) => [n.target, n.failureSummary]),
        ]),
      ).toEqual([]);
      const view = page.getByText("View data");
      await view.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByRole("dialog").locator("tbody tr")).toHaveCount(
        24,
      );
      await page.keyboard.press("Escape");
      await expect(view).toBeFocused();
      if (mode === "dark") {
        await page.getByRole("button", { name: "Switch theme" }).click();
        await page.reload();
        await page.waitForLoadState("networkidle");
        await expect(page.locator("html")).toHaveAttribute(
          "data-theme",
          "light",
        );
      }
    }
  });
