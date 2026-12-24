import { expect, test } from "@playwright/test";

const admin = { id: 1, fullName: "Water Admin", role: "admin", email: "admin@example.test" };

// A newer deployment changes the entry script; the open app must offer a refresh.
test("an open Water app offers a refresh when a newer version is deployed", async ({ page }) => {
  await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), admin);
  await page.route((url) => url.pathname.startsWith("/api/"), (route) => route.fulfill({ json: route.request().url().includes("authSession") ? admin : {} }));
  let deployed = false;
  await page.route((url) => url.searchParams.has("__faako_update_check"), async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    return route.fulfill({ response, body: deployed ? html.replace("/src/main.jsx", "/assets/index-newer.js") : html });
  });

  await page.goto("/login");
  await expect(page.getByRole("complementary", { name: "App update available" })).toHaveCount(0);

  deployed = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const notice = page.getByRole("complementary", { name: "App update available" });
  await expect(notice).toContainText("A newer version of REEBS Water is available.");
  await expect(notice.getByRole("button", { name: "Refresh now" })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
