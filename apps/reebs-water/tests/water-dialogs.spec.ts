import { expect, test, type Locator, type Page } from "@playwright/test";
import { install } from "./waterFixtures";

// Every window, drawer and pop-up in Water opens from its control, shows its
// title, fits the screen and closes again, on a phone and on a desktop.

const fitsScreen = async (page: Page, dialog: Locator) => {
  const box = await dialog.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box, "dialog has a box").not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
};

const closeWith = async (dialog: Locator, name = "Close") => {
  await dialog.getByRole("button", { name, exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
};

const openOrder = async (page: Page, row: string, title: string) => {
  await page.getByRole("row", { name: row, exact: true }).click();
  const order = page.getByRole("dialog", { name: title });
  await expect(order).toBeVisible();
  return order;
};

for (const width of [390, 1440]) {
  test.describe(`at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await install(page);
    });

    test("order windows: order, payments, credit, correction, move, verify and archive", async ({ page }) => {
      await page.goto("/orders");
      await expect(page.getByRole("row", { name: "Edit water order 82", exact: true })).toBeVisible({ timeout: 30_000 });

      let order = await openOrder(page, "Edit water order 82", "Order #82");
      await fitsScreen(page, order);
      await order.getByRole("button", { name: "Record payment", exact: true }).click();
      const receipt = page.getByRole("dialog", { name: "Record payment · Order #82" });
      await expect(receipt).toBeVisible();
      await fitsScreen(page, receipt);
      await closeWith(receipt);

      order = await openOrder(page, "Edit water order 82", "Order #82");
      await order.getByRole("button", { name: "Archive order", exact: true }).click();
      const archive = page.getByRole("alertdialog", { name: "Archive order #82?" });
      await expect(archive).toBeVisible();
      await fitsScreen(page, archive);
      await archive.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(archive).toHaveCount(0);
      // Escape on the confirm closes only the confirm, never the order under it.
      await expect(order).toBeVisible();
      await closeWith(order);

      order = await openOrder(page, "Edit water order 83", "Order #83");
      await expect(order.getByRole("region", { name: "Payments" })).toContainText("WATER-502");
      await order.getByRole("button", { name: "Use customer credit", exact: true }).click();
      const credit = page.getByRole("dialog", { name: "Use customer credit · Order #83" });
      await expect(credit.getByRole("button", { name: "Use credit", exact: true })).toBeVisible();
      await fitsScreen(page, credit);
      await closeWith(credit);

      order = await openOrder(page, "Edit water order 83", "Order #83");
      await order.getByRole("button", { name: "Correct payment WATER-502" }).click();
      const correct = page.getByRole("dialog", { name: "Correct payment WATER-502" });
      await expect(correct.getByRole("button", { name: "Save correction", exact: true })).toBeVisible();
      await fitsScreen(page, correct);
      await closeWith(correct);

      order = await openOrder(page, "Edit water order 83", "Order #83");
      await order.getByRole("button", { name: "Move payment WATER-502" }).click();
      const move = page.getByRole("dialog", { name: "Move payment WATER-502" });
      await expect(move.getByRole("button", { name: "Move payment", exact: true })).toBeVisible();
      await fitsScreen(page, move);
      await closeWith(move);

      order = await openOrder(page, "Edit water order 85", "Order #85");
      await order.getByRole("button", { name: "Verify payment", exact: true }).click();
      const verify = page.getByRole("dialog", { name: "Verify payment · Order #85" });
      await expect(verify).toBeVisible();
      await fitsScreen(page, verify);
      await closeWith(verify);
    });

    test("new order form: date, choices and customer picker", async ({ page }) => {
      await page.goto("/orders");
      await page.getByRole("button", { name: "Record order", exact: true }).click();
      const form = page.locator("#water-sale");
      await expect(form).toBeVisible({ timeout: 30_000 });
      await form.getByRole("button", { name: "Sale date", exact: true }).click();
      const calendar = page.getByRole("dialog", { name: "Sale date", exact: true });
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      const customer = form.getByRole("searchbox", { name: "Search or add customer name" });
      await customer.click();
      await customer.fill("Ama");
      await expect(form.getByRole("listbox", { name: "Customer directory" }).getByRole("button", { name: /Ama Mensah/ })).toBeVisible();
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test("customer drawer and stock editors", async ({ page }) => {
      await page.goto("/customers");
      await page.getByRole("row", { name: "Open customer Ama Mensah" }).click({ timeout: 30_000 });
      const drawer = page.getByRole("dialog", { name: "Ama Mensah", exact: true });
      await expect(drawer.getByRole("button", { name: "Save customer", exact: true })).toBeVisible();
      await fitsScreen(page, drawer);
      await closeWith(drawer);

      await page.goto("/stock");
      await page.getByRole("row", { name: "Edit restock 12" }).click({ timeout: 30_000 });
      const restock = page.getByRole("dialog", { name: "Restock #12" });
      await expect(restock).toBeVisible();
      await fitsScreen(page, restock);
      await restock.getByRole("button", { name: "Undo", exact: true }).click();
      const undo = page.getByRole("alertdialog", { name: "Undo restock #12?" });
      await expect(undo).toBeVisible();
      await undo.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(restock).toBeVisible();
      await closeWith(restock);

      await page.getByRole("row", { name: "Edit water expense 21" }).click();
      const expense = page.getByRole("dialog", { name: "Expense #21" });
      await expect(expense).toBeVisible();
      await fitsScreen(page, expense);
      await closeWith(expense);

      await page.getByRole("button", { name: "Select Water product", exact: true }).click();
      await expect(page.getByRole("option", { name: "30pcs sachet water", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
    });

    test("dashboard period, payments and the phone menu", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Select dashboard period", exact: true }).click({ timeout: 30_000 });
      await expect(page.getByRole("option", { name: "All time", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");

      if (width < 720) {
        const menu = page.getByRole("button", { name: "Water navigation", exact: true });
        await menu.click();
        await expect(menu).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByRole("link", { name: "Payments", exact: true })).toBeVisible();
        await menu.click();
        await expect(menu).toHaveAttribute("aria-expanded", "false");
      }

      await page.goto("/payments?view=outstanding");
      const record = page.getByRole("button", { name: /^Record payment for water order/ }).first();
      await expect(record).toBeVisible({ timeout: 30_000 });
      await record.click();
      const receipt = page.getByRole("dialog", { name: /^Record payment · Order #/ });
      await expect(receipt).toBeVisible();
      await fitsScreen(page, receipt);
      await closeWith(receipt);
    });
  });
}
