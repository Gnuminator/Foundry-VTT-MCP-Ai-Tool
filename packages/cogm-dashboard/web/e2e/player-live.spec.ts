// What a player can do on the player page (/player): pick a name, see a roll request and press
// Roll (and every line a failed roll can show), sit through a lost stream, and send a portrait.
// The layout and what survives a reconnect are in player-page.spec.ts. Every route is faked in
// the browser; made-up values only. Nothing waits on a fixed time: a read in flight is held by
// the fake until the test lets it go.
import { expect, test, type Page, type Route } from '@playwright/test';

import { apiBody, fakeCommonRoutes, settle } from './support';

const ME_KEY = 'e2e-me-key';
const MARA = { userId: 'u1', name: 'Mara' };
const ORIN = { userId: 'u2', name: 'Orin' };

const BRENNA = { id: 'a1', name: 'Brenna', hp: { value: 18, max: 32 }, conditions: [] };

interface RollRequest {
  buttonId: string;
  label: string;
}

interface Table {
  /** The names /api/player/names gives. */
  names: { userId: string; name: string }[];
  /** /api/me: the player's own characters and open roll requests. */
  sheets: { id: string; name: string; hp: { value: number; max: number }; conditions: string[] }[];
  rollRequests: RollRequest[];
  portraitEnabled: boolean;
  /** What the one stream answer carries. */
  status: string;
  rolls: { id: string; label: string; userId: string; sentAt: number }[];
}

const table = (over: Partial<Table> = {}): Table => ({
  names: [MARA, ORIN],
  sheets: [BRENNA],
  rollRequests: [],
  portraitEnabled: true,
  status: 'live',
  rolls: [],
  ...over,
});

const stateFrame = (status: string, title = 'Harbor Town'): [string, unknown] => [
  'state',
  {
    status,
    world: { title, systemId: 'dnd5e' },
    scene: 'Harbor',
    combat: null,
    events: [],
    session: { open: true, endedAt: null },
  },
];

const sse = (retry: number, frames: [string, unknown][]): string =>
  `retry: ${retry}\n\n${frames
    .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('')}`;

const streamAnswer = (route: Route, body: string): Promise<void> =>
  route.fulfill({ status: 200, contentType: 'text/event-stream', body });

/** The routes every test of this page needs. `device` is what the browser already remembers. */
async function fakeTable(
  page: Page,
  t: Table,
  device: { key?: boolean; who?: { userId: string; name: string } } = {}
): Promise<void> {
  await page.addInitScript(
    ([key, who]) => {
      if (key) localStorage.setItem('cogm_me_key', key);
      // Only once: a pick the page changes or drops must stay changed after a reload.
      if (who && !sessionStorage.getItem('seeded')) localStorage.setItem('cogm_player_who', who);
      sessionStorage.setItem('seeded', '1');
    },
    [device.key === false ? '' : ME_KEY, device.who ? JSON.stringify(device.who) : ''] as const
  );
  await fakeCommonRoutes(page);
  await page.route('**/api/player/usage', route => route.fulfill({ status: 204 }));
  await page.route('**/api/player/names', route =>
    route.fulfill({ json: apiBody('/api/player/names', t.names) })
  );
  await page.route('**/api/me', route =>
    route.fulfill({
      json: {
        userId: MARA.userId,
        userName: MARA.name,
        sheets: t.sheets,
        rollRequests: t.rollRequests,
        portraitEnabled: t.portraitEnabled,
      },
    })
  );
  await page.route('**/api/me/stash', route =>
    route.fulfill({ status: 503, json: { error: 'No stash in this test.' } })
  );
  // One answer, with a retry so long the page never asks again while the test runs: every
  // redraw of the buttons comes from the page's own reads.
  await page.route('**/api/player/stream**', route =>
    streamAnswer(route, sse(600_000, [stateFrame(t.status), ['rolls', { open: t.rolls }]]))
  );
}

const ROLL: RollRequest = { buttonId: 'b1', label: 'Perception' };
const openRoll = (userId = MARA.userId): Table['rolls'][number] => ({
  id: 'r1',
  label: 'Perception',
  userId,
  sentAt: Date.now(),
});

// --- The name picker -------------------------------------------------------------------

test('a new device is asked who it is, and remembers the pick', async ({ page }) => {
  await fakeTable(page, table(), { key: false });
  await page.goto('/player');

  const picker = page.locator('#who-picker');
  await expect(picker.getByRole('button')).toHaveText(['Mara', 'Orin', 'Skip']);
  await picker.getByRole('button', { name: 'Mara' }).click();

  await expect(picker).toBeHidden();
  await expect(page.locator('#who-name')).toHaveText('Playing as Mara');
  await expect(page.locator('#who-change')).toHaveText('Not you? Change');

  await page.reload();
  await expect(page.locator('#who-name')).toHaveText('Playing as Mara');
  await expect(picker).toBeHidden();
});

test('Skip keeps the page nameless and is not asked again', async ({ page }) => {
  await fakeTable(page, table(), { key: false });
  await page.goto('/player');

  await page.locator('#who-picker').getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#who-picker')).toBeHidden();
  await expect(page.locator('#who-name')).toHaveText('No name picked');
  await expect(page.locator('#who-change')).toHaveText('Pick your name');

  await page.reload();
  await expect(page.locator('#who-name')).toHaveText('No name picked');
  await expect(page.locator('#who-picker')).toBeHidden();
});

test('Change forgets the name and asks again', async ({ page }) => {
  await fakeTable(page, table(), { key: false, who: MARA });
  await page.goto('/player');
  await expect(page.locator('#who-name')).toHaveText('Playing as Mara');

  await page.locator('#who-change').click();
  await expect(page.locator('#who-picker')).toBeVisible();
  await page.locator('#who-picker').getByRole('button', { name: 'Orin' }).click();
  await expect(page.locator('#who-name')).toHaveText('Playing as Orin');

  await page.reload();
  await expect(page.locator('#who-name')).toHaveText('Playing as Orin');
});

test('with nobody known there is no picker and nothing to pick', async ({ page }) => {
  await fakeTable(page, table({ names: [] }), { key: false });
  const names = page.waitForResponse('**/api/player/names');
  await page.goto('/player');
  await names;

  await expect(page.locator('#who-name')).toHaveText('No name picked');
  await expect(page.locator('#who-picker')).toBeHidden();
  await expect(page.locator('#who-change')).toBeHidden();
});

// --- A roll request ---------------------------------------------------------------------

test('a roll request shows the banner and a Roll button for the player it is for', async ({
  page,
}) => {
  await fakeTable(page, table({ rollRequests: [ROLL], rolls: [openRoll()] }), { who: MARA });
  await page.goto('/player');

  const banner = page.locator('#roll-banner');
  await expect(banner).toContainText('The GM asked you to roll: Perception');
  await expect(banner).toContainText('Press Roll under "You" below');
  await expect(page.locator('#mine-rolls .mine-roll')).toContainText('Perception');
  await expect(page.locator('#mine-rolls').getByRole('button', { name: 'Roll' })).toBeEnabled();
});

test('a request for someone else shows no banner', async ({ page }) => {
  await fakeTable(page, table({ rolls: [openRoll(ORIN.userId)] }), { who: MARA });
  await page.goto('/player');
  await expect(page.locator('#who-name')).toHaveText('Playing as Mara');
  await expect(page.locator('#mine')).toBeVisible();
  await expect(page.locator('#roll-banner')).toBeHidden();
});

test('without the private link the banner says where to roll and has no button', async ({
  page,
}) => {
  await fakeTable(page, table({ rolls: [openRoll()] }), { key: false, who: MARA });
  await page.goto('/player');

  await expect(page.locator('#roll-banner')).toContainText('Roll it in Foundry, or open your own');
  await expect(page.locator('#mine')).toBeHidden();
});

test('pressing Roll sends the request once and takes the button away', async ({ page }) => {
  const t = table({ rollRequests: [ROLL], rolls: [openRoll()] });
  await fakeTable(page, t, { who: MARA });
  const posts: { body: unknown; key: string | undefined }[] = [];
  let release = (): void => undefined;
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route('**/api/me/roll', async route => {
    const req = route.request();
    posts.push({ body: req.postDataJSON(), key: req.headers()['x-cogm-me'] });
    await held;
    // The server's next read no longer has the request.
    t.rollRequests = [];
    await route.fulfill({ json: { ok: true, message: 'Rolled.' } });
  });
  await page.goto('/player');

  const button = page.locator('#mine-rolls').getByRole('button', { name: 'Roll' });
  await button.click();
  // While the roll is on its way the button cannot be pressed again.
  await expect(page.locator('#mine-rolls .roll-note')).toHaveText('Rolling...');
  await expect(button).toBeDisabled();
  release();

  await expect(page.locator('#mine-rolls .mine-roll')).toHaveCount(0);
  expect(posts).toEqual([{ body: { buttonId: 'b1' }, key: ME_KEY }]);
});

const FAILURES = [
  {
    name: 'a refusal with its own words',
    answer: { status: 409, json: { error: 'Rolling from this page is switched off right now.' } },
    line: 'Rolling from this page is switched off right now.',
  },
  {
    name: 'a roll already going',
    answer: { status: 429, json: { error: 'Your last roll is still going.' } },
    line: 'Your last roll is still going.',
  },
  {
    name: 'a refusal with no words',
    answer: { status: 400, json: {} },
    line: 'The roll did not work. Ask your GM.',
  },
  {
    name: 'a server failure, whose words stay hidden',
    answer: { status: 502, json: { error: 'TypeError: cannot read properties of null' } },
    line: 'Could not roll. Ask your GM.',
  },
  { name: 'a lost connection', answer: null, line: 'Could not roll. Ask your GM.' },
];

for (const failure of FAILURES) {
  test(`a roll that fails with ${failure.name} says so and can be tried again`, async ({
    page,
  }) => {
    await fakeTable(page, table({ rollRequests: [ROLL] }), { who: MARA });
    let posts = 0;
    await page.route('**/api/me/roll', route => {
      posts += 1;
      return failure.answer ? route.fulfill(failure.answer) : route.abort();
    });
    await page.goto('/player');

    const button = page.locator('#mine-rolls').getByRole('button', { name: 'Roll' });
    await button.click();
    await expect(page.locator('#mine-rolls .roll-note')).toHaveText(failure.line);
    await expect(button).toBeEnabled();

    await button.click();
    await expect.poll(() => posts).toBe(2);
  });
}

// --- The stream -------------------------------------------------------------------------

/** Records every text the status badge shows, so a label that is replaced at once still counts. */
async function watchStatus(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { statusLog: string[] }).statusLog = seen;
    document.addEventListener('DOMContentLoaded', () => {
      const el = document.getElementById('status');
      if (!el) return;
      new MutationObserver(() => {
        const text = el.textContent ?? '';
        if (seen[seen.length - 1] !== text) seen.push(text);
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  });
  return () => page.evaluate(() => (window as unknown as { statusLog: string[] }).statusLog);
}

test('a dropped stream says Reconnecting and comes back with the next state', async ({ page }) => {
  await fakeTable(page, table(), { who: MARA });
  const statuses = await watchStatus(page);
  let answers = 0;
  let release = (): void => undefined;
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route('**/api/player/stream**', async route => {
    answers += 1;
    if (answers === 1) return streamAnswer(route, sse(200, [stateFrame('live', 'First Harbor')]));
    await held;
    return streamAnswer(route, sse(600_000, [stateFrame('live', 'Second Harbor')]));
  });
  await page.goto('/player');

  await expect(page.locator('#status')).toHaveText('Reconnecting. Wait a moment.');
  release();
  await expect(page.locator('#world')).toHaveText('Second Harbor');
  await expect
    .poll(async () => (await statuses()).slice(0, 3))
    .toEqual(['Live', 'Reconnecting. Wait a moment.', 'Live']);
});

test('a refused stream makes the page connect again by itself', async ({ page }) => {
  await page.clock.install();
  await fakeTable(page, table(), { who: MARA });
  let answers = 0;
  await page.route('**/api/player/stream**', route => {
    answers += 1;
    return answers === 1
      ? route.fulfill({ status: 502, json: { error: 'down' } })
      : streamAnswer(route, sse(600_000, [stateFrame('live', 'Back Again')]));
  });
  await page.goto('/player');

  // A non-200 answer ends EventSource for good; the page makes a new one after 2 to 5 seconds.
  await expect(page.locator('#status')).toHaveText('Reconnecting. Wait a moment.');
  await page.clock.runFor(6000);
  await expect(page.locator('#world')).toHaveText('Back Again');
  expect(answers).toBe(2);
});

for (const [status, line] of [
  ['foundry-offline', 'Foundry is offline. Wait a moment.'],
  ['disconnected', 'Not connected. Wait a moment.'],
] as const) {
  test(`the world being ${status} shows on the badge`, async ({ page }) => {
    await fakeTable(page, table({ status }), { who: MARA });
    const statuses = await watchStatus(page);
    await page.goto('/player');
    await expect.poll(async () => (await statuses())[0]).toBe(line);
  });
}

for (const [name, answer] of [
  ['a link that no longer works', { status: 401, json: { error: 'This link is not valid.' } }],
  ['a closed table', { status: 503, json: { error: 'The table is not open right now.' } }],
] as const) {
  test(`${name} leaves out the private card and keeps the rest of the page`, async ({ page }) => {
    await fakeTable(page, table(), { who: MARA });
    // A sheet in the refused answer: a page that ignored the status would show the card.
    await page.route('**/api/me', route =>
      route.fulfill({ status: answer.status, json: { ...answer.json, sheets: [BRENNA] } })
    );
    const me = page.waitForResponse('**/api/me');
    await page.goto('/player');
    await me;
    await settle(page);

    await expect(page.locator('#world')).toHaveText('Harbor Town');
    await expect(page.locator('#mine')).toBeHidden();
  });
}

// --- The portrait -----------------------------------------------------------------------

const PICTURE = { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') };

async function fakePortrait(
  page: Page,
  answer: { status?: number; json: unknown }
): Promise<{ url: URL; key: string | undefined; body: string | null }[]> {
  const uploads: { url: URL; key: string | undefined; body: string | null }[] = [];
  await page.route('**/api/me/portrait**', route => {
    const req = route.request();
    uploads.push({
      url: new URL(req.url()),
      key: req.headers()['x-cogm-me'],
      body: req.postData(),
    });
    return route.fulfill(answer);
  });
  return uploads;
}

test('Upload my portrait sends the picture for the chosen character', async ({ page }) => {
  const second = { ...BRENNA, id: 'a2', name: 'Wren' };
  await fakeTable(page, table({ sheets: [BRENNA, second] }), { who: MARA });
  const uploads = await fakePortrait(page, { json: { actorName: 'Wren' } });
  await page.goto('/player');

  await page.locator('#portrait-actor').selectOption('a2');
  await page.locator('#portrait-token').selectOption('portrait');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload my portrait' }).click();
  await (await chooser).setFiles(PICTURE);

  await expect(page.locator('#portrait-note')).toHaveText('Done: Wren has your new picture.');
  expect(uploads).toHaveLength(1);
  expect(uploads[0]?.url.searchParams.get('actor')).toBe('a2');
  expect(uploads[0]?.url.searchParams.get('target')).toBe('portrait');
  expect(uploads[0]?.key).toBe(ME_KEY);
  expect(uploads[0]?.body).toBe('not really a png');
});

test('one character needs no character choice, and the token goes with it', async ({ page }) => {
  await fakeTable(page, table(), { who: MARA });
  const uploads = await fakePortrait(page, { json: {} });
  await page.goto('/player');

  // The field starts hidden in the page, so wait for the character before judging it.
  await expect(page.locator('#mine-chars')).toContainText('Brenna');
  await expect(page.locator('#portrait-actor-field')).toBeHidden();
  await page.locator('#portrait-file').setInputFiles(PICTURE);
  await expect(page.locator('#portrait-note')).toHaveText('Done.');
  expect(uploads[0]?.url.searchParams.get('actor')).toBe('a1');
  expect(uploads[0]?.url.searchParams.get('target')).toBe('both');
});

test('a file that is not a picture is turned away without being sent', async ({ page }) => {
  await fakeTable(page, table(), { who: MARA });
  const uploads = await fakePortrait(page, { json: {} });
  await page.goto('/player');

  await page
    .locator('#portrait-file')
    .setInputFiles({ name: 'me.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.locator('#portrait-note')).toHaveText('Only PNG, JPG or WebP pictures work.');
  expect(uploads).toHaveLength(0);
});

for (const [name, answer, line] of [
  [
    'a refusal with its own words',
    { status: 409, json: { error: 'Not your character.' } },
    'Not your character.',
  ],
  [
    'a server failure',
    { status: 502, json: { error: 'stack trace' } },
    'Could not save your picture. Ask your GM.',
  ],
] as const) {
  test(`an upload that fails with ${name} says so and can be tried again`, async ({ page }) => {
    await fakeTable(page, table(), { who: MARA });
    const uploads = await fakePortrait(page, answer);
    await page.goto('/player');
    await expect(page.locator('#mine-chars')).toContainText('Brenna');

    await page.locator('#portrait-file').setInputFiles(PICTURE);
    await expect(page.locator('#portrait-note')).toHaveText(line);
    await expect(page.locator('#portrait-pick')).toBeEnabled();
    await page.locator('#portrait-file').setInputFiles(PICTURE);
    await expect.poll(() => uploads.length).toBe(2);
  });
}

test('with portraits switched off the control is not shown', async ({ page }) => {
  await fakeTable(page, table({ portraitEnabled: false }), { who: MARA });
  await page.goto('/player');
  await expect(page.locator('#mine-chars')).toContainText('Brenna');
  await expect(page.locator('#mine-portrait')).toBeHidden();
});
