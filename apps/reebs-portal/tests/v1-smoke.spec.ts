// REEBS Portal v1 browser smoke test (RB-32): the v1.0.0 modules, plus Customers and
// Suppliers from v1.1.0 (SH-01).
//
// Runs against a built portal (PORTAL_PREVIEW_URL) or the dev server. Every
// /api request is answered from synthetic fixtures and every other request
// that leaves this machine is aborted, so the test never reaches a real API,
// font host or analytics service. It also proves the portal still renders
// when those hosts are down.
import { test, expect as baseExpect, type Page } from '@playwright/test';
import * as api from './fixtures/v1-api';

// `vite preview` serves uncompressed files and sign-in still loads the
// storefront footer, so a cold first page can take several seconds.
const expect = baseExpect.configure({ timeout: 15_000 });

type Session = { signedIn: boolean };

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

const respond = (session: Session, method: string, pathname: string, view: string | null) => {
  const path = pathname.replace(/^\/api\//, '');
  if (path === 'v1/auth/login' && method === 'POST') {
    session.signedIn = true;
    return json(api.owner);
  }
  if (path === 'v1/auth/logout') {
    session.signedIn = false;
    return json({ ok: true });
  }
  if (path === 'v1/auth/bootstrap/status') return json({ available: false });
  if (path === 'websiteContent') return json({ content: null });
  if (!session.signedIn) return json(api.unauthorized, 401);

  switch (path) {
    case 'v1/auth/session': return json(api.owner);
    case 'v1/portal-settings': return json(api.portalSettings);
    case 'dashboardOverview': return json(api.dashboardOverview);
    case 'sourceCategories': return json(api.sourceCategories);
    case 'specificCategories': return json(api.specificCategories);
    case 'vendors': return json(api.vendors);
    case 'customers': return json(api.customers);
    case 'inventory': return json(view ? [] : api.inventory);
    case 'staffProfile': return json(api.staffProfile);
    case 'users': return json(api.users);
    default: return json({ error: `No smoke fixture for ${method} /api/${path}` }, 404);
  }
};

const openPortal = async (page: Page) => {
  const session: Session = { signedIn: false };
  const appOrigin = new URL(test.info().project.use.baseURL || 'http://127.0.0.1:5174').origin;
  const unhandled: string[] = [];
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      const reply = respond(session, request.method(), url.pathname, url.searchParams.get('view'));
      if (reply.status === 404) unhandled.push(`${request.method()} ${url.pathname}`);
      return route.fulfill(reply);
    }
    if (url.origin === appOrigin) return route.continue();
    return route.abort();
  });

  return { session, unhandled, pageErrors };
};

const signIn = async (page: Page) => {
  await page.goto('/login');
  await page.locator('input[type="password"]').first().waitFor();
  await page.locator('input[type="text"]').first().fill('ama_owner');
  await page.locator('input[type="password"]').first().fill('synthetic-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/admin/);
};

// The element a tap at the centre of this control would reach is the control
// itself: nothing (such as the portal's top bar on phones) covers it.
const isOnTop = (locator: import('@playwright/test').Locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit && (hit === element || element.contains(hit)));
  });

const viewports = [
  { name: 'desktop', size: { width: 1280, height: 860 } },
  { name: 'mobile', size: { width: 390, height: 844 } },
];

for (const { name, size } of viewports) {
  test.describe(`portal v1 smoke (${name})`, () => {
    test.use({ viewport: size });

    test('sign-in page renders without external hosts', async ({ page }) => {
      const { pageErrors } = await openPortal(page);
      await page.goto('/login');
      await expect(page.locator('input[type="password"]').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
      expect(pageErrors).toEqual([]);
    });

    test('signed-out visitors are sent to sign in', async ({ page }) => {
      await openPortal(page);
      await page.goto('/admin/inventory');
      await page.waitForURL(/\/login/);
      await expect(page.locator('input[type="password"]').first()).toBeVisible();
    });

    test('the v1 modules open and an inactive one redirects', async ({ page }) => {
      const { unhandled, pageErrors } = await openPortal(page);
      await signIn(page);
      await expect(page.getByRole('heading', { level: 1, name: /Welcome back, Ama/ })).toBeVisible();
      // One main landmark per page, from the shell (UI-07).
      await expect(page.getByRole('main')).toHaveCount(1);

      await page.goto('/admin/inventory');
      await expect(page.getByRole('heading', { level: 1, name: 'Stock Management' })).toBeVisible();
      await expect(page.getByText('Smoke Test Balloon Pack').first()).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);

      // Adjust stock is a drawer with its actions in view, on phones too (UI-01).
      const openItem = name === 'mobile'
        ? page.locator('.inventory-mobile-row').first()
        : page.getByRole('button', { name: 'Smoke Test Balloon Pack', exact: true });
      await openItem.click();
      await page.getByRole('button', { name: 'Adjust stock', exact: true }).last().click();
      const adjustSheet = page.getByRole('dialog', { name: 'Smoke Test Balloon Pack' });
      await expect(adjustSheet).toContainText('Adjust stock · ID 101');
      await expect(page.getByRole('button', { name: 'Confirm update' })).toBeInViewport({ ratio: 1 });
      // The panel's close button is not covered by the portal's top bar.
      expect(await isOnTop(page.getByRole('button', { name: 'Close stock adjustment' }))).toBe(true);
      await page.getByRole('button', { name: 'Close stock adjustment' }).click();
      await expect(adjustSheet).toHaveCount(0);

      await page.goto('/admin/settings');
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);
      // Users are added only in Users & Permissions; the old Settings tab link goes there.
      await expect(page.getByRole('tab', { name: 'User Management' })).toHaveCount(0);
      await page.goto('/admin/settings?tab=users');
      await page.waitForURL((url) => url.pathname === '/admin/roles');

      await page.goto('/admin/roles');
      await expect(page.getByRole('heading', { level: 1, name: 'Users & Permissions' })).toBeVisible();
      await expect(page.getByText('Kofi Staff').first()).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);

      // Customers and Suppliers are on from v1.1.0; their old addresses still work.
      await page.goto('/admin/crm');
      await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
      await expect(page.getByText('Smoke Test Customer').first()).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);
      await page.goto('/admin/customers');
      await page.waitForURL((url) => url.pathname === '/admin/crm');

      await page.goto('/admin/suppliers');
      await expect(page.getByRole('heading', { level: 1, name: 'Suppliers' })).toBeVisible();
      await expect(page.getByText('Smoke Test Supplier').first()).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);
      await page.goto('/admin/vendors');
      await page.waitForURL((url) => url.pathname === '/admin/suppliers');

      // Orders is switched off and must not open.
      await page.goto('/admin/orders');
      await page.waitForURL((url) => url.pathname === '/admin');

      expect(unhandled).toEqual([]);
      expect(pageErrors).toEqual([]);
    });
  });
}
