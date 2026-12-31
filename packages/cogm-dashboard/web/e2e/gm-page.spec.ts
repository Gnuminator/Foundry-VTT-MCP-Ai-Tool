// The GM page (item gm-page-wrapper) at /gm: Foundry in one pane, the live strip in the other. A
// stand-in page plays Foundry (page.route on a made-up host): it posts the map pick up to its
// parent like the module does, or refuses to be framed. Nothing here needs a world.
import { expect, test, type Page } from '@playwright/test';

import { GM_TOKEN, apiBody, fakeCommonRoutes, fakeTools, ok, settle } from './support';

const FOUNDRY = 'http://foundry.test:30000';
const NL = String.fromCharCode(10);

const FIGHT = [
  ['b', 'Brannoc', true],
  ['g1', 'Goblin', false],
  ['g2', 'Goblin', false],
].map(([id, name, isPC], i) => ({
  id,
  name,
  initiative: 19 - i,
  isCurrentTurn: i === 0,
  hp: { value: 20, max: 20, temp: 0 },
  conditions: [],
  isPC,
  category: isPC ? 'pc' : 'enemy',
  defeated: false,
  deathSaves: null,
  tokenId: `tk-${id}`,
}));

async function setup(
  page: Page,
  info: { status?: number; json: unknown } = {
    json: apiBody('/api/gm-page', { foundryUrl: FOUNDRY, foundryOrigin: FOUNDRY }),
  }
): Promise<void> {
  await page.setViewportSize({ width: 1700, height: 900 });
  await fakeApp(page);
  await page.route('**/api/gm-page', route => route.fulfill(info));
}

/** The dashboard's routes with a three-creature fight, for any page of the app (the strip window too). */
async function fakeApp(page: Page): Promise<void> {
  await fakeCommonRoutes(page);
  await fakeTools(page, () => ok({}), { playSession: true });
  await page.route('**/api/stream**', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: [
        'retry: 600000',
        '',
        'event: settings',
        `data: ${JSON.stringify({ gmActionsEnabled: true })}`,
        '',
        'event: combat',
        `data: ${JSON.stringify({
          combat: { active: true, round: 1, turn: 0, current: FIGHT[0], combatants: FIGHT },
        })}`,
        '',
        '',
      ].join(NL),
    })
  );
}

/**
 * A Foundry stand-in like the module: it says hello to its parent after a short delay and posts
 * its pick only after it hears ready (and again whenever the parent says ready).
 */
async function fakeFoundry(page: Page, tokenIds: string[]): Promise<void> {
  await page.route(`${FOUNDRY}/**`, route =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><title>Foundry</title><body style="background:#222;color:#eee">Foundry' +
        `<script>const send=()=>parent.postMessage({type:'fmb-live-pick',tokenIds:${JSON.stringify(tokenIds)}},'*');` +
        "addEventListener('message',e=>{if(e.data&&e.data.type==='fmb-live-ready')send()});" +
        "setTimeout(()=>parent.postMessage({type:'fmb-live-hello'},'*'),50);</script></body>",
    })
  );
}

const load = (page: Page): Promise<unknown> => page.goto(`/gm?token=${GM_TOKEN}`);
const goblin = (page: Page): ReturnType<Page['getByRole']> =>
  page.getByRole('button', { name: 'Goblin 1', exact: true });

test('shows Foundry in a frame and the strip beside it, and a map pick picks in the strip', async ({
  page,
}) => {
  await setup(page);
  await fakeFoundry(page, ['tk-g1']);
  await load(page);
  await expect(page.locator('iframe[title="Foundry"]')).toHaveAttribute('src', FOUNDRY);
  await expect(page.locator('#live-strip')).toBeVisible();
  await expect(goblin(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#live-pick')).toContainText('Goblin 1');
});

test('a message that is not from the Foundry frame picks nothing', async ({ page }) => {
  await setup(page);
  await page.route(`${FOUNDRY}/**`, route =>
    route.fulfill({ contentType: 'text/html', body: 'Foundry' })
  );
  await load(page);
  await expect(page.locator('#live-strip')).toBeVisible();
  await page.evaluate(() =>
    window.postMessage({ type: 'fmb-live-pick', tokenIds: ['tk-g1'] }, '*')
  );
  await settle(page);
  await expect(goblin(page)).toHaveAttribute('aria-pressed', 'false');
});

test('says plainly when Foundry refuses to be framed, with a way to open its own tab', async ({
  page,
}) => {
  await page.clock.install();
  await setup(page);
  await page.route(`${FOUNDRY}/**`, route =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'X-Frame-Options': 'DENY' },
      body: 'Foundry',
    })
  );
  await load(page);
  await expect(page.locator('#live-strip')).toBeVisible();
  const banner = page.getByText("Can't see Foundry here");
  await expect(banner).toHaveCount(0);
  await page.clock.fastForward(9000);
  await expect(banner).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Foundry in its own tab' })).toBeVisible();
  await page.getByRole('button', { name: 'Hide' }).click();
  await expect(banner).toHaveCount(0);
});

test('keeps the layout per browser: strip left, and a divider the keyboard can move', async ({
  page,
}) => {
  await setup(page);
  await fakeFoundry(page, []);
  await load(page);
  const divider = page.getByRole('separator', { name: 'Resize the live strip' });
  await expect(divider).toHaveAttribute('aria-valuenow', '420');
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '436');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '372');
  await page.keyboard.press('Enter');
  await expect(divider).toHaveAttribute('aria-valuenow', '420');
  await page.keyboard.press('Home');
  await expect(divider).toHaveAttribute('aria-valuenow', '320');

  await page.getByRole('button', { name: 'Strip left' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Strip left' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  const strip = await page.locator('aside[aria-label="Live strip"]').boundingBox();
  const frame = await page.locator('iframe[title="Foundry"]').boundingBox();
  expect(strip!.x).toBeLessThan(frame!.x);
  expect(strip!.width).toBe(320);
  const handle = await page.getByRole('separator').boundingBox();
  expect(strip!.x + strip!.width).toBeLessThanOrEqual(handle!.x);
  expect(handle!.x).toBeLessThan(frame!.x);
  // Tab and screen-reader order follows the screen: the strip comes before Foundry in the DOM.
  const stripFirst = await page.evaluate(() => {
    const aside = document.querySelector('aside[aria-label="Live strip"]')!;
    const iframe = document.querySelector('iframe[title="Foundry"]')!;
    return Boolean(aside.compareDocumentPosition(iframe) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(stripFirst).toBe(true);
});

test('Foundry alone leaves the strip out and offers its own window', async ({ page }) => {
  await setup(page);
  await fakeFoundry(page, []);
  await load(page);
  await page.getByRole('button', { name: 'Foundry alone' }).click();
  await expect(page.locator('#live-strip')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open the strip window' })).toBeVisible();
});

test('the strip window gets the map pick through the GM page, and asks for it when it opens', async ({
  page,
}) => {
  await setup(page);
  await fakeFoundry(page, ['tk-g1']);
  await load(page);
  await expect(goblin(page)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Foundry alone' }).click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open the strip window' }).click();
  const popup = await popupPromise;
  // The new window has no fakes yet: give it the app's routes, then load it again as the strip.
  await fakeApp(popup);
  await popup.reload();
  await expect(popup.getByRole('button', { name: 'Goblin 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(popup.getByText('Map picks come from the GM page')).toBeVisible();
});

test('a window that gets smaller keeps the same Foundry frame', async ({ page }) => {
  await setup(page);
  await fakeFoundry(page, []);
  await load(page);
  const frame = page.locator('iframe[title="Foundry"]');
  await expect(frame).toBeVisible();
  await frame.evaluate(el => ((el as HTMLElement).dataset.keep = 'yes'));
  await page.setViewportSize({ width: 1200, height: 900 });
  await settle(page);
  await expect(page.locator('iframe[title="Foundry"][data-keep="yes"]')).toHaveCount(1);
  await page.setViewportSize({ width: 1700, height: 900 });
  await expect(page.locator('iframe[title="Foundry"][data-keep="yes"]')).toHaveCount(1);
});

test('nobody may frame the GM page, even with the strip query', async ({ page }) => {
  await setup(page);
  const res = await page.goto(`/gm?strip=1&token=${GM_TOKEN}`);
  expect(res?.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
});

test('a narrow window shows the strip alone and loads no Foundry frame', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await load(page);
  await expect(page.locator('#live-strip')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open Foundry in its own tab' })).toBeVisible();
});

test('is for the GM: a player is sent to the player view, and a missing address is said', async ({
  page,
}) => {
  await setup(page, {
    status: 403,
    json: { code: 'gm-required', error: 'GM access is required.' },
  });
  await load(page);
  await expect(page.getByRole('alert')).toContainText('This page is for the GM');
  await expect(page.getByRole('link', { name: 'Open the player view' })).toHaveAttribute(
    'href',
    '/player'
  );

  await setup(page, { json: apiBody('/api/gm-page', { foundryUrl: null, foundryOrigin: null }) });
  await load(page);
  await expect(page.getByRole('alert')).toContainText('does not know Foundry’s address');
});

test('a token picked in Foundry leaves the keyboard there; a pick in the strip takes it', async ({
  page,
}) => {
  await setup(page);
  await page.route(`${FOUNDRY}/**`, route =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><title>Foundry</title><button id="token">Goblin token</button>' +
        "<script>document.getElementById('token').addEventListener('click',()=>" +
        "parent.postMessage({type:'fmb-live-pick',tokenIds:['tk-g1']},'*'));</script>",
    })
  );
  await load(page);
  await expect(page.locator('#live-strip')).toBeVisible();
  await page.frameLocator('iframe[title="Foundry"]').locator('#token').click();
  await expect(page.locator('#live-act')).toBeVisible();
  await settle(page);
  await expect(page.locator('#damage-amount')).toHaveCount(0);
  await expect(page.locator('iframe[title="Foundry"]')).toBeFocused();

  // Its card is already picked: a click opens the controls, and the form takes the keyboard.
  await goblin(page).click();
  await expect(page.locator('#damage-amount')).toBeFocused();
});

/** A Foundry stand-in with one button per map selection, as the module posts them. */
async function fakeSelections(page: Page): Promise<(name: string) => Promise<void>> {
  const picks: Record<string, string[]> = {
    none: [],
    brannoc: ['tk-b'],
    goblin1: ['tk-g1'],
    goblin2: ['tk-g2'],
    all: ['tk-b', 'tk-g1', 'tk-g2'],
  };
  await page.route(`${FOUNDRY}/**`, route =>
    route.fulfill({
      contentType: 'text/html',
      body:
        `<!doctype html><title>Foundry</title>${Object.entries(picks)
          .map(
            ([name, ids]) =>
              `<button id="${name}" data-ids='${JSON.stringify(ids)}'>${name}</button>`
          )
          .join(
            ''
          )}<script>document.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>` +
        `parent.postMessage({type:'fmb-live-pick',tokenIds:JSON.parse(b.dataset.ids)},'*')));</script>`,
    })
  );
  return name => page.frameLocator('iframe[title="Foundry"]').locator(`#${name}`).click();
}

const who = (page: Page): ReturnType<Page['locator']> => page.locator('#live-pick span').first();

test('map selections are quiet: the name and Act, nothing that moves the header or roll buttons', async ({
  page,
}) => {
  await setup(page);
  const select = await fakeSelections(page);
  await load(page);
  await expect(page.locator('#live-strip')).toBeVisible();
  const still = ['#live-next-turn', '#live-roll-party', '#live-roll-again'];
  const where = async (): Promise<unknown[]> =>
    Promise.all(still.map(async id => page.locator(id).boundingBox()));
  const before = await where();
  for (const [name, line, act] of [
    ['goblin1', 'Goblin 1 selected', 'Act on Goblin 1'],
    ['brannoc', 'Brannoc selected', 'Act on Brannoc'],
    ['all', '3 selected', 'Act on 3'],
    ['goblin2', 'Goblin 2 selected', 'Act on Goblin 2'],
    ['goblin1', 'Goblin 1 selected', 'Act on Goblin 1'],
  ] as const) {
    await select(name);
    await expect(who(page)).toHaveText(line);
    await expect(page.locator('#live-act')).toHaveText(act);
    await expect(page.locator('#damage-form')).toHaveCount(0);
    await expect(page.locator('#live-conditions')).toBeHidden();
    await expect(page.locator('#live-roll-picked')).toHaveCount(0);
    await expect(page.locator('#live-pick button:visible')).toHaveCount(1);
    expect(await where()).toEqual(before);
  }
});

test('Act opens the controls for that creature, and another selection quiets the strip', async ({
  page,
}) => {
  await setup(page);
  const select = await fakeSelections(page);
  await load(page);
  await select('goblin1');
  await page.locator('#live-act').click();
  await expect(page.locator('#damage-amount')).toBeFocused();
  await expect(page.locator('#live-cond-fold')).toBeVisible();
  // The same selection again keeps them open.
  await select('goblin1');
  await settle(page);
  await expect(page.locator('#damage-amount')).toBeVisible();
  await select('goblin2');
  await expect(page.locator('#live-act')).toHaveText('Act on Goblin 2');
  await expect(page.locator('#damage-form')).toHaveCount(0);
  // A card click opens everything at once, its own card too.
  await page.getByRole('button', { name: 'Goblin 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Goblin 2', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.locator('#damage-amount')).toBeFocused();
  await expect(page.locator('#live-cond-fold')).toBeVisible();
});

test('an amount being typed stays on its creature until Cancel, then the map selection shows', async ({
  page,
}) => {
  await setup(page);
  const select = await fakeSelections(page);
  await load(page);
  await select('goblin1');
  await page.locator('#live-act').click();
  await page.locator('#damage-amount').fill('7');
  await select('brannoc');
  await settle(page);
  await expect(page.locator('#damage-amount')).toHaveValue('7');
  await expect(page.locator('#damage-apply')).toContainText('Goblin 1');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#live-act')).toHaveText('Act on Brannoc');
  await expect(page.locator('#damage-form')).toHaveCount(0);
});
