// My character (/me): how it opens from a link, what it says when the link is dead or the table
// is closed, and the Downtime card. The stale-numbers bar after good reads is in me-stale.spec.ts
// and the connector card in me-connector.spec.ts. Every route is faked in the browser; made-up
// values only.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { fakeCommonRoutes, settle } from './support';

const NOT_VALID = 'This link is not valid. Ask your GM for a new one.';
const CLOSED = 'The table is not open right now. Try again later.';

const ME = {
  userId: 'u1',
  userName: 'Mara',
  sheets: [],
  rollRequests: [],
  theme: 'neutral',
  privateRolls: [],
};

interface Entry {
  id: string;
  text: string;
  updatedAt: string;
}

/** The routes /me reads besides /api/me; the cards this spec is not about stay hidden. */
async function fakeSideRoutes(page: Page): Promise<void> {
  await fakeCommonRoutes(page);
  await page.route('**/api/me/usage', route => route.fulfill({ status: 204 }));
  await page.route('**/api/me/connector', route => route.fulfill({ json: { enabled: false } }));
  for (const path of ['**/api/me/diary', '**/api/me/keepsakes']) {
    await page.route(path, route => route.fulfill({ status: 501, json: { error: 'Not here.' } }));
  }
}

async function withKey(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('cogm_me_key', 'e2e-me-key'));
}

/** An in-memory /api/me/downtime, as the server keeps it; `fail` answers every write instead. */
async function fakeDowntime(
  page: Page,
  entries: Entry[],
  fail: () => { status: number; json: unknown } | 'offline' | null = () => null
): Promise<{ method: string; path: string; body: unknown }[]> {
  const writes: { method: string; path: string; body: unknown }[] = [];
  let next = 1;
  await page.route('**/api/me/downtime**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      writes.push({ method: req.method(), path, body: req.postDataJSON() as unknown });
      const failure = fail();
      if (failure === 'offline') return route.abort();
      if (failure) return route.fulfill(failure);
    }
    if (req.method() === 'POST') {
      const { id, text } = req.postDataJSON() as { id?: string; text: string };
      const entry = { id: id ?? `n${next++}`, text, updatedAt: '2027-01-02T12:00:00.000Z' };
      const at = entries.findIndex(e => e.id === entry.id);
      if (at < 0) entries.push(entry);
      else entries[at] = entry;
    }
    if (req.method() === 'DELETE') {
      const id = path.split('/').pop();
      entries.splice(
        entries.findIndex(e => e.id === id),
        1
      );
    }
    return route.fulfill({ json: { entries } });
  });
  return writes;
}

// --- The link ---------------------------------------------------------------------------

test('the key in the address is kept and taken out of the address', async ({ page }) => {
  await fakeSideRoutes(page);
  const keys: (string | undefined)[] = [];
  await page.route('**/api/me', route => {
    keys.push(route.request().headers()['x-cogm-me']);
    return route.fulfill({ json: ME });
  });
  await fakeDowntime(page, []);
  await page.goto('/me?k=from-the-link');

  await expect(page).toHaveURL(/\/me$/);
  await expect(page.locator('#me-main')).toContainText('owns no character yet');
  expect(keys[0]).toBe('from-the-link');
  expect(await page.evaluate(() => localStorage.getItem('cogm_me_key'))).toBe('from-the-link');
});

test('without a link the page asks for it', async ({ page }) => {
  await fakeSideRoutes(page);
  await page.goto('/me');
  await expect(page.locator('#me-main')).toHaveText('Open the link your GM sent you.');
});

// --- A dead link, a closed table --------------------------------------------------------

test('a link that never worked says so on the page, with no stale bar', async ({ page }) => {
  await page.clock.install();
  await fakeSideRoutes(page);
  await withKey(page);
  let reads = 0;
  await page.route('**/api/me', route => {
    reads += 1;
    return route.fulfill({ status: 401, json: { error: NOT_VALID } });
  });
  await fakeDowntime(page, []);
  await page.goto('/me');

  await expect(page.locator('#me-main')).toHaveText(NOT_VALID);
  // The page skips a tick while a read is in flight, so a third read means the second was
  // handled: that is the one that would show the bar.
  await page.clock.runFor(8000);
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
  await settle(page);
  await page.clock.runFor(8000);
  await expect.poll(() => reads).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#me-updated')).toContainText('Not updated');
  await expect(page.locator('#me-stale')).toBeHidden();
});

test('a closed table says so, and the page fills in when it opens', async ({ page }) => {
  await page.clock.install();
  await fakeSideRoutes(page);
  await withKey(page);
  let open = false;
  await page.route('**/api/me', route =>
    open ? route.fulfill({ json: ME }) : route.fulfill({ status: 503, json: { error: CLOSED } })
  );
  await fakeDowntime(page, []);
  await page.goto('/me');
  await expect(page.locator('#me-main')).toHaveText(CLOSED);

  open = true;
  await page.clock.runFor(8000);
  await expect(page.locator('#me-main')).toContainText('owns no character yet');
  await expect(page.locator('#me-updated')).toContainText('Updated');
});

// --- Downtime ---------------------------------------------------------------------------

async function openDowntime(page: Page): Promise<void> {
  await fakeSideRoutes(page);
  await withKey(page);
  await page.route('**/api/me', route => route.fulfill({ json: ME }));
  await page.goto('/me');
  await page.locator('#me-downtime summary').click();
}

const items = (page: Page): Locator => page.locator('#me-downtime .dt-list .dt-text');

test('adding a downtime entry sends it and lists it', async ({ page }) => {
  const writes = await fakeDowntime(page, []);
  await openDowntime(page);

  const box = page.getByRole('textbox', { name: 'Downtime entry' });
  await box.fill('Brenna mends the net.');
  await page.locator('#me-downtime').getByRole('button', { name: 'Save' }).click();

  await expect(items(page)).toHaveText(['Brenna mends the net.']);
  await expect(box).toHaveValue('');
  expect(writes).toEqual([
    { method: 'POST', path: '/api/me/downtime', body: { text: 'Brenna mends the net.' } },
  ]);
});

test('editing changes the entry it came from, and Cancel leaves it', async ({ page }) => {
  const writes = await fakeDowntime(page, [
    { id: 'd1', text: 'Train with the sword.', updatedAt: '' },
  ]);
  await openDowntime(page);
  const card = page.locator('#me-downtime');
  const box = page.getByRole('textbox', { name: 'Downtime entry' });

  await card.getByRole('button', { name: 'Edit' }).click();
  await expect(box).toHaveValue('Train with the sword.');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(box).toHaveValue('');
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeHidden();
  expect(writes).toEqual([]);

  await card.getByRole('button', { name: 'Edit' }).click();
  await box.fill('Train with the bow.');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(items(page)).toHaveText(['Train with the bow.']);
  expect(writes).toEqual([
    { method: 'POST', path: '/api/me/downtime', body: { text: 'Train with the bow.', id: 'd1' } },
  ]);
});

test('Delete removes the entry', async ({ page }) => {
  const writes = await fakeDowntime(page, [
    { id: 'd1', text: 'First wish.', updatedAt: '' },
    { id: 'd2', text: 'Second wish.', updatedAt: '' },
  ]);
  await openDowntime(page);
  await expect(items(page)).toHaveText(['First wish.', 'Second wish.']);

  await page
    .locator('#me-downtime li')
    .filter({ hasText: 'First wish.' })
    .getByText('Delete')
    .click();
  await expect(items(page)).toHaveText(['Second wish.']);
  expect(writes).toMatchObject([{ method: 'DELETE', path: '/api/me/downtime/d1' }]);
});

for (const [name, failure, line] of [
  [
    'a refusal',
    { status: 400, json: { error: 'Write something first.' } },
    'Write something first.',
  ],
  ['a refusal with no words', { status: 500, json: {} }, 'Could not save. Try again.'],
  ['a lost connection', 'offline' as const, 'Could not reach the table.'],
] as const) {
  test(`a save that fails with ${name} keeps the text and says why`, async ({ page }) => {
    await fakeDowntime(page, [], () => failure);
    await openDowntime(page);

    const box = page.getByRole('textbox', { name: 'Downtime entry' });
    await box.fill('A wish to keep.');
    await page.locator('#me-downtime').getByRole('button', { name: 'Save' }).click();

    await expect(page.locator('#me-downtime .dt-status')).toHaveText(line);
    await expect(box).toHaveValue('A wish to keep.');
    await expect(items(page)).toHaveCount(0);
  });
}
