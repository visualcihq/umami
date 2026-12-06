// Screenshots of the main screens for VisualCI, which compares each one with
// the approved screenshot and shows what changed for review.
//
// The data comes from the sample data generator (scripts/seed-data.ts), run
// with visualci/clock.mjs so it is the same on every run, and the browser
// clock is fixed too (VISUALCI_BROWSER_NOW).
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { type Auth, loginPage } from '../helpers';

const OUT = process.env.VISUALCI_OUT ?? 'visualci-out';
// The sample data fills every hour of its last day, so the browser's clock is
// set near the end of that day (the server's starts after it: see the workflow).
const BROWSER_NOW = Date.parse(process.env.VISUALCI_BROWSER_NOW ?? '2030-01-15T23:50:00Z');

const widths = { desktop: 1440, phone: 390 };
const modes = ['light', 'dark'] as const;

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.use({ timezoneId: 'UTC', locale: 'en-US' });

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  // Wait until nothing has changed in the DOM for 800 ms (max 10 s), then for
  // the charts to finish their animation.
  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        let timer = setTimeout(done, 800);
        const observer = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(done, 800);
        });
        const limit = setTimeout(done, 10_000);
        function done() {
          observer.disconnect();
          clearTimeout(limit);
          resolve();
        }
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      }),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
}

async function shoot(page: Page, name: string, width: number, mode: string) {
  const file = path.join(OUT, name, `${width}-${mode}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The app scrolls inside its own container, so a full-page screenshot stops at
  // the viewport. Grow the viewport by what that container hides, then shoot.
  const viewport = page.viewportSize()!;
  const hidden = await page.evaluate(() => {
    let most = 0;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const { overflowY } = getComputedStyle(el);
      if (overflowY === 'auto' || overflowY === 'scroll') {
        most = Math.max(most, el.scrollHeight - el.clientHeight);
      }
    }
    return most;
  });
  if (hidden > 0) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height + hidden });
    await settle(page);
  }
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' });
  await page.setViewportSize(viewport);
}

async function prepare(page: Page, mode: string, locale: string) {
  await page.clock.setSystemTime(BROWSER_NOW);
  await page.addInitScript(
    ({ mode, locale }) => {
      localStorage.setItem('umami.theme', JSON.stringify(mode));
      localStorage.setItem('umami.locale', JSON.stringify(locale));
      localStorage.setItem('umami.timezone', JSON.stringify('UTC'));
      localStorage.setItem('umami.date-range', JSON.stringify('7day'));
    },
    { mode, locale },
  );
  await page.emulateMedia({ colorScheme: mode as 'light' | 'dark', reducedMotion: 'reduce' });
}

async function websiteIds(page: Page, auth: Auth) {
  const response = await page.request.get('/api/websites?pageSize=100', {
    headers: { Authorization: auth.authorization },
  });
  expect(response.status(), await response.text()).toBe(200);
  const { data } = await response.json();
  const id = (name: string) => data.find((w: { name: string }) => w.name === name)?.id;
  return { saas: id('Demo SaaS'), blog: id('Demo Blog') };
}

for (const [device, width] of Object.entries(widths)) {
  for (const mode of modes) {
    test(`screens ${device} ${mode}`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: device === 'phone' ? 844 : 900 });

      // Logged out
      await prepare(page, mode, 'en-US');
      await page.goto('/login');
      await settle(page);
      await shoot(page, 'login', width, mode);

      const auth = await loginPage(page, request);
      await page.goto('/websites');
      await settle(page);
      await shoot(page, 'websites', width, mode);

      const { saas, blog } = await websiteIds(page, auth);
      expect(saas, 'run scripts/seed-data.ts first').toBeTruthy();

      const screens: [string, string][] = [
        ['dashboard', '/dashboard'],
        ['saas/overview', `/websites/${saas}`],
        ['saas/events', `/websites/${saas}/events`],
        ['saas/sessions', `/websites/${saas}/sessions`],
        ['saas/compare', `/websites/${saas}/compare`],
        ['saas/breakdown', `/websites/${saas}/breakdown`],
        ['saas/revenue', `/websites/${saas}/revenue`],
        ['saas/utm', `/websites/${saas}/utm`],
        ['saas/journeys', `/websites/${saas}/journeys`],
        ['saas/retention', `/websites/${saas}/retention`],
        ['blog/overview', `/websites/${blog}`],
        ['settings/preferences', '/settings/preferences'],
        ['settings/websites', '/settings/websites'],
      ];

      for (const [name, url] of screens) {
        await page.goto(url);
        await settle(page);
        await shoot(page, name, width, mode);
      }
    });
  }
}

// The website overview in languages with long labels (the weekly traffic card's
// hour labels, number formats).
for (const locale of ['ja-JP', 'zh-CN', 'de-DE']) {
  test(`overview ${locale}`, async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, 'light', locale);
    const auth = await loginPage(page, request);
    const { saas } = await websiteIds(page, auth);
    await page.goto(`/websites/${saas}`);
    await settle(page);
    await shoot(page, `saas/overview-${locale}`, 1440, 'light');
  });
}
