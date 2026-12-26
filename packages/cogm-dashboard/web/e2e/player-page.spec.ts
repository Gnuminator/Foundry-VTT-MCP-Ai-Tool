// The player page (/player) on a phone: the fight stays above the party stash, and what a player
// has open stays open when the stream reconnects or a new handout arrives. The player stream is a
// plain page's EventSource, faked here: each answer ends at once with a short retry, so every
// next answer is a reconnect.
import { expect, test, type Page } from '@playwright/test';

import { apiBody, fakeCommonRoutes } from './support';

const handout = (id: string, title: string): Record<string, unknown> => ({
  id,
  title,
  html: `<p>Text of ${title}.</p>`,
  revealedAt: '2026-11-12T12:00:00.000Z',
});

const FIGHT = {
  active: true,
  round: 2,
  turn: 0,
  combatants: ['Harbor thug', 'Brenna', 'Orin'].map((name, i) => ({
    id: `c${i}`,
    name,
    initiative: 17 - i,
    isCurrentTurn: i === 0,
    isPC: i > 0,
    actorId: null,
    side: i > 0 ? 'pc' : 'enemy',
    defeated: false,
    hp: null,
    hpBand: null,
    conditions: [],
  })),
};

/** Fakes the player page's routes; `handouts` is read again on every (re)connect. */
async function fakePlayerPage(
  page: Page,
  handouts: () => Record<string, unknown>[]
): Promise<{ answers: () => number }> {
  let answers = 0;
  // A linked player who has picked a name, so no name picker pushes the page down.
  await page.addInitScript(() => {
    localStorage.setItem('cogm_me_key', 'e2e-me-key');
    localStorage.setItem('cogm_player_who', JSON.stringify({ userId: 'u1', name: 'Mara' }));
  });
  await fakeCommonRoutes(page);
  await page.route('**/api/player/usage', route => route.fulfill({ status: 204 }));
  await page.route('**/api/player/handout-seen', route => route.fulfill({ status: 204 }));
  await page.route('**/api/player/names', route =>
    route.fulfill({
      json: apiBody('/api/player/names', [{ userId: 'u1', name: 'Mara' }]),
    })
  );
  await page.route('**/api/me', route =>
    route.fulfill({
      json: {
        userId: 'u1',
        userName: 'Mara',
        sheets: [{ id: 'a1', name: 'Brenna', hp: { value: 18, max: 32 }, conditions: [] }],
        rollRequests: [],
      },
    })
  );
  await page.route('**/api/me/stash', route =>
    route.fulfill({
      json: {
        totalGold: 120,
        holders: [
          {
            name: 'Brenna',
            items: Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i + 1}`, quantity: 1 })),
          },
        ],
      },
    })
  );
  await page.route('**/api/player/stream**', route => {
    answers += 1;
    const frames: [string, unknown][] = [
      [
        'state',
        {
          status: 'live',
          world: { title: 'Harbor Town', systemId: 'dnd5e' },
          scene: 'Harbor',
          combat: FIGHT,
          events: [{ id: 'e1', timestampMs: 0, type: 'scene', text: 'The party arrived.' }],
          session: { open: true, endedAt: null },
        },
      ],
      ['handouts', { handouts: handouts() }],
    ];
    const body = `retry: 200\n\n${frames
      .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      .join('')}`;
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  return { answers: () => answers };
}

test.use({ viewport: { width: 375, height: 812 } });

test('on a phone the fight is above the folded party stash, and the choice is kept', async ({
  page,
}) => {
  await fakePlayerPage(page, () => []);
  await page.goto('/player');

  const stash = page.locator('#card-stash');
  await expect(stash).toBeVisible();
  await expect(page.locator('#combat').getByText('Harbor thug')).toBeVisible();
  await expect(page.getByText('Item 1', { exact: true })).toBeHidden();

  const top = async (selector: string): Promise<number> =>
    (await page.locator(selector).boundingBox())?.y ?? -1;
  expect(await top('#card-combat')).toBeLessThan(812);
  expect(await top('#card-combat')).toBeLessThan(await top('#card-feed'));
  expect(await top('#card-feed')).toBeLessThan(await top('#card-stash'));

  await stash.locator('summary').click();
  await expect(page.getByText('Item 1', { exact: true })).toBeVisible();
  // The page saves the choice from the details' toggle event, a queued task: wait for it, or the
  // reload can overtake it on a loaded runner.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cogm_stash_open'))).toBe('1');
  await page.reload();
  await expect(page.getByText('Item 1', { exact: true })).toBeVisible();
});

test('an open handout survives a reconnect and a new handout', async ({ page }) => {
  let list = [handout('h1', 'Wanted poster')];
  const stream = await fakePlayerPage(page, () => list);
  await page.goto('/player');

  const poster = page.locator('details[data-handout="h1"]');
  await poster.locator('summary').click();
  await expect(page.getByText('Text of Wanted poster.')).toBeVisible();
  // Marks the node: the same node after the next frames means it was not drawn again.
  await poster.evaluate(node => node.setAttribute('data-kept', 'yes'));

  const afterReconnect = stream.answers() + 2;
  await expect.poll(() => stream.answers()).toBeGreaterThanOrEqual(afterReconnect);
  await expect(poster).toHaveAttribute('data-kept', 'yes');
  await expect(poster).toHaveAttribute('open', '');

  list = [...list, handout('h2', 'A sealed letter')];
  await expect(page.locator('details[data-handout="h2"]')).toBeVisible();
  await expect(poster).toHaveAttribute('data-kept', 'yes');
  await expect(poster).toHaveAttribute('open', '');

  // A restarted dashboard can send an empty list before it has read the handouts again.
  list = [];
  await expect(poster).toHaveCount(0);
  list = [handout('h1', 'Wanted poster')];
  await expect(poster).toHaveAttribute('open', '');
});
