import { expect, test, type Page } from "@playwright/test";

// The printable drill plan (issue #34, SPEC §2 beat 7), on the production
// build in fake mode: "Print drill plan" on F1's Drill screen opens
// /b/F1/drill/print, whose figures are the ones the screen shows, and the
// plan prints on one US Letter page.

async function drillDone(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/b/F1/drill");
  await expect(page.getByTestId("drill-board")).toBeVisible();
  const skip = page.getByRole("button", { name: "Skip to the result" });
  if (await skip.isVisible()) await skip.click();
  await expect(page.getByTestId("drill-time")).toHaveAttribute("data-phase", "done");
}

/** Each row's cells as text, trimmed. */
const rows = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim())),
  );

/** Pages in a PDF: its page objects (`/Type /Page`, not the `/Type /Pages` tree). */
const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length;

test("Print drill plan opens the plan, and its figures are the Drill screen's", async ({ page }) => {
  await drillDone(page);
  const time = await page.getByTestId("drill-time").getAttribute("aria-label");
  const panel = page.locator("aside");
  const headcount = (await panel.getByText(/^Floor \d+ · \d+ occupants?$/).textContent())!.match(/· (\d+) occupants?$/)![1];
  const blocked = await page.getByTestId("blocked-stair-name").textContent();
  const zones = await rows(page, "zone-row");
  expect(zones.length).toBeGreaterThan(0);

  const print = page.getByTestId("print-drill-plan");
  await expect(print).toBeEnabled();
  await print.click();
  await expect(page).toHaveURL(/\/b\/F1\/drill\/print$/);
  const plan = page.getByTestId("drill-plan");
  await expect(plan).toBeVisible();

  await expect(plan.getByTestId("plan-building")).toHaveText("Halvorsen Tower");
  await expect(plan.getByTestId("plan-time")).toHaveText(time!);
  await expect(plan.getByTestId("plan-headcount")).toHaveText(`${headcount} occupants`);
  await expect(plan.getByTestId("plan-blocked")).toHaveText(blocked!);
  expect(await rows(page, "plan-zone-row")).toEqual(zones);
  await expect(plan.getByTestId("plan-disclaimer")).toContainText(
    "A planning aid, not a life-safety calculation. Headcount is estimated from CoStar's occupied area.",
  );
  await expect(plan.getByTestId("plan-disclaimer")).toContainText("not a certified evacuation plan");
  await expect(plan.getByTestId("plan-headcount-rule")).toContainText("÷ 250 sf per person");
  await expect(plan.getByTestId("plan-signoff")).toContainText("Fire safety director");
  await expect(plan.getByTestId("plan-blocked-stair")).toHaveCount(1);
  await expect(plan.getByTestId("plan-warden-mark")).toHaveCount(await plan.getByTestId("plan-warden-row").count());
});

test("the plan is reached and printed from the keyboard, with a real print button", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
  await drillDone(page);
  await page.getByTestId("print-drill-plan").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/b\/F1\/drill\/print$/);
  await expect(page.getByTestId("drill-plan")).toBeVisible();

  const button = page.getByRole("button", { name: "Print" });
  await expect(button).toBeEnabled();
  expect(await button.evaluate((el) => el.tagName)).toBe("BUTTON");
  // Tab reaches it.
  let reached = false;
  for (let i = 0; i < 30 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await button.evaluate((el) => el === document.activeElement);
  }
  expect(reached).toBe(true);
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test("the plan fits one US Letter page, with nothing of the app around it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/b/F1/drill/print");
  await expect(page.getByTestId("drill-plan")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("top-bar")).toBeHidden();
  await expect(page.getByTestId("plan-print")).toBeHidden();
  const pdf = await page.pdf({ format: "Letter" });
  expect(pageCount(pdf)).toBe(1);
});
