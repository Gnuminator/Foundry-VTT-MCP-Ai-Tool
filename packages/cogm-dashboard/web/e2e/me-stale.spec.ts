// My character (/me) says at the top that its numbers are old (3.9): after two failed reads in a
// row, and also when a read just never answers. Faked in the browser; made-up values only.
import { expect, test, type Page, type Route } from '@playwright/test';

import { fakeCommonRoutes } from './support';

type Read = 'ok' | 'fail' | 'hang' | 'refused';

const BODY = {
  userId: 'u1',
  userName: 'Mara',
  sheets: [],
  rollRequests: [],
  theme: 'neutral',
  privateRolls: [],
};

async function openMe(page: Page, next: () => Read): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-27T19:00:00Z') });
  await fakeCommonRoutes(page);
  await page.addInitScript(() => localStorage.setItem('cogm_me_key', 'e2e-me-key'));
  await page.route('**/api/me', (route: Route) => {
    const read = next();
    if (read === 'hang') return;
    if (read === 'refused') {
      return route.fulfill({ status: 401, json: { error: 'This link is not valid.' } });
    }
    return read === 'ok'
      ? route.fulfill({ json: BODY })
      : route.fulfill({ status: 502, json: { error: 'down' } });
  });
  await page.route('**/api/me/connector', route => route.fulfill({ json: { enabled: false } }));
  await page.goto('/me');
}

test('two failed reads show the warning at the top, one good read takes it away', async ({
  page,
}) => {
  let read: Read = 'ok';
  await openMe(page, () => read);
  const bar = page.locator('#me-stale');
  await expect(page.locator('#me-updated')).toContainText('Updated');
  await expect(bar).toBeHidden();

  read = 'fail';
  await page.clock.runFor(8000);
  await expect(page.locator('#me-updated')).toContainText('Not updated');
  await expect(bar).toBeHidden();
  await page.clock.runFor(8000);
  await expect(bar).toHaveText(/^Last updated \d{1,2}[.:]\d{2}( [AP]M)?, not refreshing$/);

  read = 'ok';
  await page.clock.runFor(8000);
  await expect(bar).toBeHidden();
});

test('a read that never answers counts as failed after the time limit', async ({ page }) => {
  let read: Read = 'ok';
  await openMe(page, () => read);
  await expect(page.locator('#me-updated')).toContainText('Updated');

  read = 'hang';
  // Two reads that each give up after 10 seconds, and the refresh ticks between them.
  await page.clock.runFor(40_000);
  await expect(page.locator('#me-stale')).toContainText('not refreshing');
});

test('a refused link says the link no longer works, not that the table is offline', async ({
  page,
}) => {
  let read: Read = 'ok';
  await openMe(page, () => read);
  await expect(page.locator('#me-updated')).toContainText('Updated');

  read = 'refused';
  await page.clock.runFor(8000);
  await expect(page.locator('#me-updated')).toContainText('Not updated');
  await page.clock.runFor(8000);
  await expect(page.locator('#me-stale')).toContainText('Your link no longer works');
});

test('with no good read ever, the warning and the page both say so', async ({ page }) => {
  await openMe(page, () => 'fail');
  await page.clock.runFor(8000);
  await expect(page.locator('#me-stale')).toContainText('Not refreshing');
  await expect(page.locator('#me-main')).toContainText('down');
});
