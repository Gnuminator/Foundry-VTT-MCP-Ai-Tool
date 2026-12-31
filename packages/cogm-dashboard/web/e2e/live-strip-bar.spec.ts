// The action bar in the narrow strip (3.3): with a creature picked it takes at most half the
// height, so the creature list stays in view, and Apply stays reachable with the types open.
// 330x605 is a small Live window in Foundry.
import { expect, test, type Page } from '@playwright/test';

import { GM_TOKEN, fakeCommonRoutes, fakeStream, fakeTools, ok } from './support';

const creature = (n: number, isPC: boolean): Record<string, unknown> => ({
  id: `cb-${n}`,
  tokenId: `tk-${n}`,
  name: isPC ? `Hero ${n}` : `Goblin ${n}`,
  initiative: 20 - n,
  isCurrentTurn: n === 1,
  hp: { value: 9, max: 12, temp: 0 },
  conditions: [],
  isPC,
  category: isPC ? 'pc' : 'enemy',
  defeated: false,
  deathSaves: null,
});

const COMBATANTS = [1, 2, 3, 4]
  .map(n => creature(n, true))
  .concat([5, 6, 7, 8].map(n => creature(n, false)));

test.use({ viewport: { width: 330, height: 605 } });

/** A roll the party has been asked for, old enough to offer a Nudge. */
const rollRows = (): Record<string, unknown>[] =>
  [1, 2, 3, 4].map(n => ({
    id: `roll-${n}`,
    sentAt: Date.now() - 6 * 60 * 1000,
    label: 'Perception Skill Check',
    isPublic: false,
    targetName: `Hero ${n}`,
    status: 'sent',
  }));

async function open(page: Page, rows: Record<string, unknown>[] = []): Promise<{ name: string }[]> {
  await fakeCommonRoutes(page);
  await fakeStream(page, [
    { event: 'settings', data: { gmActionsEnabled: true } },
    {
      event: 'status',
      data: {
        controlChannel: 'connected',
        foundry: 'reachable',
        lastError: null,
        lastPollAt: null,
        foundryDownSince: null,
      },
    },
    { event: 'rolls', data: { rows } },
    {
      event: 'combat',
      data: {
        combat: {
          active: true,
          round: 1,
          turn: 0,
          current: COMBATANTS[0],
          combatants: COMBATANTS,
        },
      },
    },
  ]);
  const calls = await fakeTools(
    page,
    call =>
      call.name === 'plan-actor-change'
        ? ok({ planId: 'p1', risk: 'write', summary: 'x', targets: [] })
        : ok({}),
    { playSession: true }
  );
  await page.goto(`/next/?strip=1&token=${GM_TOKEN}`);
  return calls;
}

test('with a creature picked the bar stays under half the height and Apply stays in view', async ({
  page,
}) => {
  const calls = await open(page);
  await page.getByRole('button', { name: 'Goblin 5', exact: true }).click();
  await page.locator('#damage-amount').fill('5');

  // The sticky bar is the parent of the pick bar.
  const bar = page.locator('#live-pick').locator('..');
  const height = await bar.evaluate(el => el.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(605 * 0.45 + 1);

  // The list above it is not covered: the first creature is on screen, above the bar.
  const barTop = await bar.evaluate(el => el.getBoundingClientRect().top);
  const firstBottom = await page
    .locator('#live-strip li[data-id]')
    .first()
    .evaluate(el => el.getBoundingClientRect().bottom);
  expect(firstBottom).toBeLessThanOrEqual(barTop);

  // Types and conditions start folded.
  await expect(page.getByRole('button', { name: 'fire' })).toBeHidden();
  await expect(page.locator('button[data-condition="prone"]')).toBeHidden();
  await expect(page.locator('#damage-apply')).toBeInViewport({ ratio: 1 });

  await page.locator('#damage-type-fold').click();
  await expect(page.locator('#damage-apply')).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'fire' }).click();
  await expect(page.locator('#damage-type-fold')).toHaveText('Type: fire');

  await page.locator('#live-cond-fold').click();
  await page.locator('button[data-condition="prone"]').click();
  await expect.poll(() => calls.filter(c => c.name === 'plan-actor-change').length).toBe(1);
});

test('opening the controls leaves Next turn, Undo and the roll buttons where they were', async ({
  page,
}) => {
  await open(page);
  const still = ['#live-next-turn', '#live-undo', '#live-roll-party', '#live-roll-again'];
  const where = (): Promise<unknown[]> =>
    Promise.all(still.map(id => page.locator(id).boundingBox()));
  await expect(page.locator('#live-roll-party')).toBeVisible();
  const before = await where();
  for (const name of ['Goblin 5', 'Hero 1']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('#damage-amount')).toBeVisible();
    expect(await where()).toEqual(before);
  }
});

test('a roll under way moves no roll button, and Apply and Nudge stay in view', async ({
  page,
}) => {
  const still = ['#live-roll-party', '#live-roll-again'];
  const where = (): Promise<unknown[]> =>
    Promise.all(still.map(id => page.locator(id).boundingBox()));
  await open(page);
  await expect(page.locator('#live-roll-party')).toBeVisible();
  const before = await where();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, rollRows());
  await expect(page.getByTestId('roll-status')).toBeVisible();
  expect(await where()).toEqual(before);
  await page.getByRole('button', { name: 'Goblin 5', exact: true }).click();
  await page.locator('#damage-amount').fill('5');
  await expect(page.locator('#damage-apply')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /^Nudge/ })).toBeInViewport({ ratio: 1 });
  expect(await where()).toEqual(before);
});
