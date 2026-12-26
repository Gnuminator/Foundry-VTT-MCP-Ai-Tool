// The Party drawer on the React dashboard: the get-party read (POST /api/tool, faked here), the
// member rows and sections, the group picker, the empty and failed states, the four one-click
// changes (plan-party-change, then apply-planned-change) with the Undo toast, the refusals (GM
// Actions off or not heard yet, a failed plan, a 403 at apply, a plan that asks first), an
// apply that times out or whose answer got lost, the gate seeded from Pre-flight's read, and
// Escape with a toast up.
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

import type { SessionSwitchesPostBody } from '../../src/api-bodies';
import {
  GM_TOKEN,
  fakeCommonRoutes,
  fakeStream,
  fakeTools,
  ok,
  toast,
  type ToolCall,
  fromMenu,
  PREFLIGHT_OK,
  switchesBody,
} from './support';

const ILVARA = {
  actorId: 'a1',
  uuid: 'Actor.a1',
  name: 'Ilvara',
  type: 'character',
  level: 3,
  hp: { value: 5, max: 20, temp: 3 },
  ac: 15,
  passivePerception: 13,
  exhaustion: 2,
  hitDice: { value: 2, max: 3 },
  deathSaves: null,
  conditions: ['Poisoned'],
  inspiration: true,
  tokens: [{ tokenId: 't1', name: 'Ilvara', hidden: true, inCombat: false }],
};

const IVARRO = {
  actorId: 'a2',
  uuid: 'Actor.a2',
  name: 'Ivarro',
  type: 'character',
  level: 3,
  hp: { value: 0, max: 30, temp: 0 },
  ac: null,
  passivePerception: null,
  exhaustion: 0,
  hitDice: null,
  deathSaves: { success: 1, failure: 2 },
  conditions: [],
  inspiration: false,
  tokens: [],
};

const GROUP = {
  actorId: 'g1',
  uuid: 'Actor.g1',
  name: 'The Party',
  primary: true,
  level: 3,
  pace: { value: 'normal', label: 'Normal', slowed: false },
  members: [ILVARA, IVARRO],
  restCards: { short: { type: 'request' } },
};

const STATE = {
  groups: [GROUP],
  paceOptions: [
    { value: 'slow', label: 'Slow' },
    { value: 'normal', label: 'Normal' },
    { value: 'fast', label: 'Fast' },
  ],
  scene: { sceneId: 's1', name: 'Maravia' },
  encounter: { combatId: 'c1', uuid: 'Combat.c1', round: 2, started: true },
  warnings: ['One actor could not be read.'],
};

const PLAN = { planId: 'p1', risk: 'write', targets: [] };
const APPLIED = { changeId: 'ch1', summary: 'Travel pace set to Fast' };
const UNDONE = { changeId: 'ch1', summary: 'Undid: Travel pace set to Fast' };

type ToolAnswer = { status?: number; json: unknown };
type Answer = (call: ToolCall) => ToolAnswer;

/** The bridge for the write tests: the party, a write plan, the apply and the undo. */
const bridge: Answer = call => {
  if (call.name === 'get-party') return ok(STATE);
  if (call.name === 'plan-party-change') return ok(PLAN);
  if (call.name === 'apply-planned-change') return ok(APPLIED);
  if (call.name === 'undo-change') return ok(UNDONE);
  return ok({});
};

const names = (calls: ToolCall[]): string[] => calls.map(c => c.name);

async function openParty(page: Page): Promise<Locator> {
  await page.goto(`/next/?token=${GM_TOKEN}`);
  await fromMenu(page, 'btn-party');
  const drawer = page.getByRole('dialog', { name: '🛡 Party' });
  await expect(drawer).toBeVisible();
  return drawer;
}

/** Pre-flight's own routes, for the tests where a refusal opens it. */
async function fakePreflight(page: Page): Promise<void> {
  await page.route('**/api/preflight', route => route.fulfill({ json: PREFLIGHT_OK }));
  await page.route('**/api/session/switches', route =>
    route.fulfill({ json: switchesBody(false) })
  );
}

const gmActions = (on: boolean): { event: string; data: unknown }[] => [
  { event: 'settings', data: { gmActionsEnabled: on } },
];

test.beforeEach(async ({ page }) => {
  await fakeCommonRoutes(page);
});

test('loads the party on open and shows each member and section', async ({ page }) => {
  await fakeStream(page, []);
  const calls = await fakeTools(page, () => ok(STATE));
  const drawer = await openParty(page);

  await expect(drawer.locator('.drawer-sub')).toHaveText('GM only. The Party, level 3, 2 members.');
  expect(calls).toEqual([{ name: 'get-party', args: {} }]);
  await expect(drawer.locator('#party-warnings .pf-warn')).toHaveText(
    'One actor could not be read.'
  );
  await expect(drawer.locator('#party-group')).toHaveCount(0);

  const rows = drawer.getByRole('list', { name: 'Members' }).locator('.party-member');
  await expect(rows.locator('.pf-label')).toHaveText(['Ilvara ★', 'Ivarro']);
  await expect(rows.nth(0).locator('.party-inspiration')).toHaveAttribute('title', 'Inspiration');
  await expect(rows.nth(0).locator('.pf-detail')).toHaveText([
    'Level 3 · AC 15 · Passive Perception 13 · Hit dice 2/3',
    'On Maravia, hidden',
  ]);
  await expect(rows.nth(0).locator('.condition-chip')).toHaveText(['Exhaustion 2', 'Poisoned']);
  // The same cached data drawn again (a button click sets the drawer busy, no refetch) must not
  // add a chip: the screenshots flaked on a third Exhaustion chip.
  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(rows.nth(0).locator('.condition-chip')).toHaveText(['Exhaustion 2', 'Poisoned']);
  await expect(rows.nth(0).locator('.hp-text')).toHaveText('5/20 +3');
  await expect(rows.nth(0).locator('.hp-fill')).toHaveClass('hp-fill low');
  await expect(rows.nth(0).locator('.hp-fill')).toHaveAttribute('style', 'width: 25%;');
  await expect(rows.nth(1).locator('.pf-detail')).toHaveText(['Level 3', 'No token on Maravia']);
  await expect(rows.nth(1).locator('.death-saves')).toHaveText('Death saves: 1 saved, 2 failed');
  await expect(rows.nth(1).locator('.hp-text')).toHaveText('0/30');

  const pace = drawer.locator('#party-pace');
  await expect(pace.locator('p')).toHaveText('Now: Normal');
  await expect(pace.getByRole('button', { name: 'Normal' })).toBeDisabled();
  await expect(pace.getByRole('button', { name: 'Fast' })).toBeEnabled();

  const combat = drawer.locator('#party-combat');
  await expect(combat.locator('p').first()).toHaveText('Encounter on Maravia, round 2.');
  await expect(combat.getByRole('button', { name: 'Add 1 to the encounter' })).toBeEnabled();
  await expect(combat.getByRole('button', { name: 'Place the party here' })).toBeEnabled();

  const rest = drawer.locator('#party-rest');
  await expect(rest.getByRole('button', { name: 'Short rest request' })).toBeEnabled();
  await expect(rest.getByRole('button', { name: 'Long rest request' })).toBeDisabled();
});

test('the combat and pace lines follow the encounter, the tokens and a slowed member', async ({
  page,
}) => {
  await fakeStream(page, []);
  let state: unknown = { ...STATE, encounter: null };
  await fakeTools(page, () => ok(state));
  const drawer = await openParty(page);
  const combat = drawer.locator('#party-combat');

  await expect(combat.locator('p').first()).toHaveText(
    'No encounter. The button starts one on Maravia.'
  );
  await expect(combat.getByRole('button', { name: 'Start an encounter with 1' })).toBeEnabled();

  const allIn = { ...ILVARA, tokens: [{ ...ILVARA.tokens[0], inCombat: true }] };
  state = {
    ...STATE,
    encounter: { ...STATE.encounter, started: false },
    groups: [
      {
        ...GROUP,
        pace: { value: 'normal', label: 'Slow', slowed: true },
        members: [allIn, IVARRO],
      },
    ],
  };
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(combat.locator('p').first()).toHaveText(
    'Encounter on Maravia, round 2 (not started).'
  );
  await expect(combat.getByRole('button', { name: 'Everyone is in the encounter' })).toBeDisabled();
  await expect(drawer.locator('.party-member').first().locator('.pf-detail').last()).toHaveText(
    'On Maravia, hidden, in the encounter'
  );
  await expect(drawer.locator('#party-pace p')).toHaveText(
    'Now: Slow. A slowed member holds the party to slow pace.'
  );
  await expect(drawer.locator('#party-pace').getByRole('button', { name: 'Normal' })).toBeEnabled();

  state = { ...STATE, groups: [{ ...GROUP, members: [IVARRO], pace: null }] };
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(combat.getByRole('button', { name: 'No party tokens on Maravia' })).toBeDisabled();
  await expect(drawer.locator('#party-pace')).toHaveText('This group has no travel pace.');

  // Without a scene the bridge reads no tokens, and the rows say nothing about them.
  state = { ...STATE, scene: null, groups: [{ ...GROUP, members: [IVARRO] }] };
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(combat).toHaveText('No active scene.');
  await expect(drawer.locator('.party-member .pf-detail')).toHaveText(['Level 3']);
});

test('Who would notice: a DC gives a tick or cross per PC and skill, and the row needs the switch', async ({
  page,
}) => {
  await fakeStream(page, []);
  const withPassives = (): unknown => ({
    ...STATE,
    groups: [
      {
        ...GROUP,
        members: [
          { ...ILVARA, passives: { perception: 13, investigation: 9, insight: null } },
          { ...IVARRO, passives: { perception: 16, investigation: 12, insight: 10 } },
        ],
      },
    ],
  });
  // The switch off: the bridge sends passives: null for every member.
  let state: unknown = {
    ...STATE,
    groups: [
      {
        ...GROUP,
        members: [
          { ...ILVARA, passives: null },
          { ...IVARRO, passives: null },
        ],
      },
    ],
  };
  const calls = await fakeTools(page, () => ok(state));
  const drawer = await openParty(page);
  // GM only: the drawer is the GM's, and with the switch off (no passives) there is no row.
  await expect(drawer.locator('.drawer-sub')).toContainText('GM only');
  await expect(drawer.locator('.party-member')).toHaveCount(2);
  await expect(drawer.locator('#party-notice')).toHaveCount(0);

  state = withPassives();
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  const notice = drawer.locator('#party-notice');
  await expect(notice).toBeVisible();
  const rows = notice.getByRole('list', { name: 'Who would notice' }).locator('li');
  await expect(rows.locator('.pf-label')).toHaveText(['Ilvara', 'Ivarro']);

  // No DC yet: scores only, no verdict marks.
  await expect(rows.nth(0).locator('.feature-pill')).toHaveText([
    'Perception 13',
    'Investigation 9',
    'Insight -',
  ]);

  await notice.getByLabel('Notice DC').fill('13');
  await expect(rows.nth(0).locator('.feature-pill')).toHaveText([
    'Perception 13 ✓',
    'Investigation 9 ✗',
    'Insight -',
  ]);
  await expect(rows.nth(1).locator('.feature-pill')).toHaveText([
    'Perception 16 ✓',
    'Investigation 12 ✗',
    'Insight 10 ✗',
  ]);

  await notice.getByLabel('Notice DC').fill('');
  await expect(rows.nth(1).locator('.feature-pill')).toHaveText([
    'Perception 16',
    'Investigation 12',
    'Insight 10',
  ]);

  // One skill picked: a single chip per character, still read only.
  await notice.getByLabel('Notice DC').fill('11');
  await notice.getByLabel('Notice skill').selectOption('investigation');
  await expect(rows.nth(0).locator('.feature-pill')).toHaveText(['Investigation 9 ✗']);
  await expect(rows.nth(1).locator('.feature-pill')).toHaveText(['Investigation 12 ✓']);
  // Still read only: picking a skill only ever read the party, nothing else went to the bridge.
  expect(new Set(names(calls))).toEqual(new Set(['get-party']));

  // The pick is remembered for the next visit in this browser.
  await page.reload();
  const again = await openParty(page);
  await expect(again.getByLabel('Notice skill')).toHaveValue('investigation');
});

test('a junk remembered notice skill falls back to all three', async ({ page }) => {
  await fakeStream(page, []);
  await page.addInitScript(() => localStorage.setItem('cogm_party_notice_skill', 'junk'));
  await fakeTools(page, () =>
    ok({
      ...STATE,
      groups: [
        {
          ...GROUP,
          members: [{ ...ILVARA, passives: { perception: 13, investigation: 9, insight: 8 } }],
        },
      ],
    })
  );
  const drawer = await openParty(page);
  const skill = drawer.getByLabel('Notice skill');
  await expect(skill).toHaveValue('all');
  await expect(
    drawer
      .locator('#party-notice')
      .getByRole('list', { name: 'Who would notice' })
      .locator('li')
      .first()
      .locator('.feature-pill')
  ).toHaveCount(3);
});

test('the group picker shows with two groups and switches without a load', async ({ page }) => {
  await fakeStream(page, []);
  const other = { ...GROUP, actorId: 'g2', name: 'Scouts', primary: false, members: [IVARRO] };
  const calls = await fakeTools(page, () => ok({ ...STATE, groups: [GROUP, other] }));
  const drawer = await openParty(page);

  const picker = drawer.getByRole('combobox', { name: 'Party group' });
  await expect(picker.locator('option')).toHaveText(['The Party (primary)', 'Scouts']);
  await picker.selectOption('g2');
  await expect(drawer.locator('.drawer-sub')).toHaveText(
    'GM only. Scouts, level 3, 1 member. Not the primary party.'
  );
  await expect(drawer.locator('.party-member .pf-label')).toHaveText('Ivarro');
  expect(names(calls)).toEqual(['get-party']);
});

test('shows the empty states', async ({ page }) => {
  await fakeStream(page, []);
  let state: unknown = { ...STATE, groups: [], warnings: [] };
  await fakeTools(page, () => ok(state));
  const drawer = await openParty(page);

  await expect(drawer.locator('.drawer-sub')).toHaveText('GM only. No party yet.');
  await expect(drawer.locator('#party-members .empty')).toHaveText(
    'No party yet. In Foundry, create an Actor of type Group, drag the characters onto it, then right-click it in the Actors tab and set it as the primary party.'
  );
  await expect(drawer.locator('#party-actions')).toHaveCount(0);

  state = { ...STATE, groups: [{ ...GROUP, members: [] }] };
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(drawer.locator('#party-members .empty')).toHaveText(
    'The group has no members. Drag characters onto it in Foundry.'
  );
  await expect(drawer.locator('.drawer-sub')).toHaveText('GM only. The Party, level 3, 0 members.');
  await expect(drawer.locator('#party-actions')).toBeVisible();
});

test('a failed load says why and a refresh recovers', async ({ page }) => {
  await fakeStream(page, []);
  let fail = true;
  await fakeTools(page, () =>
    fail ? { status: 502, json: { ok: false, error: 'Bridge not connected' } } : ok(STATE)
  );
  const drawer = await openParty(page);

  await expect(drawer.locator('.drawer-sub')).toHaveText('GM only. The party did not load.');
  await expect(drawer.locator('#party-members .empty')).toHaveText(
    "Couldn't load the party: Bridge not connected"
  );
  await expect(drawer.locator('#party-actions')).toHaveCount(0);

  fail = false;
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(drawer.getByRole('list', { name: 'Members' })).toBeVisible();
});

test('a pace click plans, applies in one click, reloads, and Undo reverts it', async ({ page }) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, bridge);
  const drawer = await openParty(page);
  await expect(drawer.getByRole('list', { name: 'Members' })).toBeVisible();

  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();
  expect(calls.slice(1, 3)).toEqual([
    { name: 'plan-party-change', args: { action: 'pace', pace: 'fast', groupId: 'g1' } },
    { name: 'apply-planned-change', args: { planId: 'p1' }, confirm: true },
  ]);
  // A write reloads the party and reads the fight again, for the live strip.
  await expect.poll(() => names(calls).slice(3)).toEqual(['get-party', 'get-combat-state']);

  await page.locator('.toast-stack .toast-undo .toast-action').click();
  await expect(toast(page, '✓ Undid: Travel pace set to Fast')).toBeVisible();
  await expect
    .poll(() => calls.slice(5))
    .toEqual([
      { name: 'undo-change', args: { changeId: 'ch1' }, confirm: true, confirmDestructive: true },
      { name: 'get-party', args: {} },
      { name: 'get-combat-state', args: {} },
    ]);
});

test('Ask for a roll: one member, then the whole party, through request-player-rolls', async ({
  page,
}) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, call =>
    call.name === 'request-player-rolls' ? ok({ success: true, message: 'sent' }) : bridge(call)
  );
  const drawer = await openParty(page);
  const asked = (): unknown[] => calls.filter(c => c.name === 'request-player-rolls');

  await drawer.locator('#party-roll-what').selectOption('save:wis');
  await drawer.locator('#party-roll-dc').fill('13');
  await drawer.getByRole('button', { name: 'Ask roll: Ivarro, Wisdom save' }).click();
  await expect(toast(page, '✓ Sent: Wisdom save DC 13 to Ivarro')).toBeVisible();
  await drawer.locator('#party-roll-advantage').selectOption('advantage');
  await drawer.locator('#party-roll-all').click();
  await expect(toast(page, '✓ Sent: Wisdom save DC 13 to 2 characters')).toBeVisible();

  const base = { rollType: 'save', rollTarget: 'wis', isPublic: false, dc: 13, flavor: 'DC 13' };
  expect(asked()).toEqual([
    {
      name: 'request-player-rolls',
      args: { ...base, targetPlayer: 'Ivarro', userConfirmedVisibility: true },
      confirm: true,
    },
    ...['Ilvara', 'Ivarro'].map(targetPlayer => ({
      name: 'request-player-rolls',
      args: {
        ...base,
        targetPlayer,
        userConfirmedVisibility: true,
        advantage: 'advantage',
      },
      confirm: true,
    })),
  ]);
});

test('each action sends its own plan, and a double click sends once', async ({ page }) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, bridge);
  const drawer = await openParty(page);
  const plans = (): unknown[] => calls.filter(c => c.name === 'plan-party-change').map(c => c.args);

  await drawer.getByRole('button', { name: 'Add 1 to the encounter' }).dblclick();
  await expect.poll(plans).toEqual([{ action: 'add-to-combat', groupId: 'g1' }]);
  await expect(drawer.getByRole('button', { name: 'Place the party here' })).toBeEnabled();
  await drawer.getByRole('button', { name: 'Place the party here' }).click();
  await expect(drawer.getByRole('button', { name: 'Short rest request' })).toBeEnabled();
  await drawer.getByRole('button', { name: 'Short rest request' }).click();
  await expect.poll(plans).toEqual([
    { action: 'add-to-combat', groupId: 'g1' },
    { action: 'place', groupId: 'g1' },
    { action: 'rest-request', rest: 'short', groupId: 'g1' },
  ]);
});

test('with GM Actions off nothing is planned and Pre-flight opens', async ({ page }) => {
  await fakeStream(page, gmActions(false));
  await fakePreflight(page);
  const calls = await fakeTools(page, bridge);
  const drawer = await openParty(page);

  await drawer.getByRole('button', { name: 'Short rest request' }).click();
  await expect(
    toast(page, 'GM Actions are off. Start session or the header Turn on button turns them on.')
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: '✈ Pre-flight' })).toBeVisible();
  // Pre-flight's Ready block reads get-play-session; nothing was planned or applied.
  expect(names(calls).filter(n => n !== 'get-play-session')).toEqual(['get-party']);
});

test('before the stream says GM Actions are on, a click plans nothing', async ({ page }) => {
  await fakeStream(page, []);
  await fakePreflight(page);
  const calls = await fakeTools(page, bridge);
  const drawer = await openParty(page);

  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(
    toast(page, 'GM Actions are off. Start session or the header Turn on button turns them on.')
  ).toBeVisible();
  expect(names(calls).filter(n => n !== 'get-play-session')).toEqual(['get-party']);
});

test('an applied change without a changeId shows no Undo', async ({ page }) => {
  await fakeStream(page, gmActions(true));
  await fakeTools(page, call =>
    call.name === 'apply-planned-change' ? ok({ summary: 'Travel pace set to Fast' }) : bridge(call)
  );
  const drawer = await openParty(page);

  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();
  await expect(page.locator('.toast-stack .toast-action')).toHaveCount(0);
});

test('an apply that times out says it may have applied and reloads the party', async ({ page }) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, call =>
    call.name === 'apply-planned-change'
      ? { status: 502, json: { ok: false, kind: 'timeout', error: 'Timed out' } }
      : bridge(call)
  );
  const drawer = await openParty(page);

  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(
    toast(page, '✗ The change timed out. It may have applied; check Recent Changes.')
  ).toBeVisible();
  await expect
    .poll(() => names(calls))
    .toEqual([
      'get-party',
      'plan-party-change',
      'apply-planned-change',
      'get-party',
      // It may have landed, so the fight is read again as well.
      'get-combat-state',
    ]);
  await expect(page.locator('.toast-stack .toast-action')).toHaveCount(0);
});

test('an apply whose answer got lost says it may have applied; a tool error does not', async ({
  page,
}) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, bridge);
  // Registered last, so it answers first: each apply fails in its own way.
  const fails = [
    // The bridge link dropped after the send.
    (route: Route): Promise<void> =>
      route.fulfill({
        status: 502,
        json: { ok: false, kind: 'channel', error: 'The bridge link closed.' },
      }),
    // A proxy gave up waiting (Cloudflare 524), with its own HTML page.
    (route: Route): Promise<void> =>
      route.fulfill({ status: 524, contentType: 'text/html', body: '<html>A timeout</html>' }),
    // The network failed.
    (route: Route): Promise<void> => route.abort('connectionreset'),
    // A 200 that still says ok: false is the tool's own no.
    (route: Route): Promise<void> =>
      route.fulfill({ json: { ok: false, kind: 'tool', error: 'Nothing to change' } }),
  ];
  await page.route('**/api/tool', route => {
    const call = route.request().postDataJSON() as ToolCall;
    if (call.name !== 'apply-planned-change') return route.fallback();
    calls.push(call);
    return fails.shift()!(route);
  });
  const drawer = await openParty(page);
  const fast = drawer.locator('#party-pace').getByRole('button', { name: 'Fast' });
  const hint = 'It may have applied; check Recent Changes.';

  await fast.click();
  await expect(toast(page, `✗ The change: The bridge link closed. ${hint}`)).toBeVisible();
  await expect(fast).toBeEnabled();
  await fast.click();
  await expect(toast(page, `✗ The change: The answer did not come back. ${hint}`)).toBeVisible();
  await expect(fast).toBeEnabled();
  await fast.click();
  await expect(toast(page, `✗ The change: Failed to fetch. ${hint}`)).toBeVisible();
  await expect(fast).toBeEnabled();
  await fast.click();
  await expect(
    page.locator('.toast-stack').getByText('✗ The change: Nothing to change', { exact: true })
  ).toBeVisible();
  // Each failure past the gate reloads the party, in case it landed.
  await expect.poll(() => names(calls).filter(n => n === 'get-party').length).toBe(5);
});

test('Pre-flight reading GM Actions on opens the gate before the stream says so', async ({
  page,
}) => {
  await fakeStream(page, []);
  await page.route('**/api/preflight', route => route.fulfill({ json: PREFLIGHT_OK }));
  await page.route('**/api/session/switches', route => route.fulfill({ json: switchesBody(true) }));
  const calls = await fakeTools(page, bridge);
  await page.goto(`/next/?token=${GM_TOKEN}`);
  await page.locator('#btn-preflight').click();
  const preflight = page.getByRole('dialog', { name: '✈ Pre-flight' });
  await expect(preflight.locator('#ready-switches')).toHaveText('✓ GM Actions');
  await page.keyboard.press('Escape');
  await expect(preflight).toBeHidden();

  await fromMenu(page, 'btn-party');
  const drawer = page.getByRole('dialog', { name: '🛡 Party' });
  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();
  expect(names(calls)).toContain('apply-planned-change');
});

test('the stream saying GM Actions are off wins over the Pre-flight read', async ({ page }) => {
  await fakeStream(page, gmActions(false));
  await page.route('**/api/preflight', route => route.fulfill({ json: PREFLIGHT_OK }));
  await page.route('**/api/session/switches', route => route.fulfill({ json: switchesBody(true) }));
  const calls = await fakeTools(page, bridge);
  await page.goto(`/next/?token=${GM_TOKEN}`);
  await page.locator('#btn-preflight').click();
  const preflight = page.getByRole('dialog', { name: '✈ Pre-flight' });
  await expect(preflight.locator('#ready-switches')).toHaveText('○ GM Actions');
  await page.keyboard.press('Escape');

  await fromMenu(page, 'btn-party');
  const drawer = page.getByRole('dialog', { name: '🛡 Party' });
  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(
    toast(page, 'GM Actions are off. Start session or the header Turn on button turns them on.')
  ).toBeVisible();
  expect(names(calls)).not.toContain('plan-party-change');
});

test('Escape after a change closes the drawer and keeps the Undo toast', async ({ page }) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, bridge);
  const drawer = await openParty(page);

  await drawer.locator('#party-pace').getByRole('button', { name: 'Fast' }).click();
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.locator('.drawer-backdrop')).toHaveCount(0);
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();

  await page.locator('.toast-stack .toast-undo .toast-action').click();
  await expect(toast(page, '✓ Undid: Travel pace set to Fast')).toBeVisible();
  expect(calls.filter(c => c.name === 'undo-change')).toHaveLength(1);
});

test('a failed plan, a refused apply and a plan that needs a confirm all say so', async ({
  page,
}) => {
  await fakeStream(page, gmActions(true));
  await fakePreflight(page);
  const partyOff =
    '"AI Tool: Party (writes)" is switched off. In Foundry, open the Settings tab, Game Settings, Foundry AI Tool and turn on "AI Tool: Party (writes)".';
  let answer: Answer = call =>
    call.name === 'plan-party-change'
      ? { status: 422, json: { ok: false, error: partyOff } }
      : bridge(call);
  const calls = await fakeTools(page, call => answer(call));
  const drawer = await openParty(page);
  const fast = drawer.locator('#party-pace').getByRole('button', { name: 'Fast' });

  await fast.click();
  // A switch to turn on is said as a hint (no red cross, no tool name).
  await expect(toast(page, partyOff)).toBeVisible();
  expect(names(calls)).toEqual(['get-party', 'plan-party-change']);

  // The server refuses with 403 when GM Actions went off after the page last heard.
  answer = (call): ToolAnswer =>
    call.name === 'apply-planned-change'
      ? { status: 403, json: { code: 'gm-actions-disabled', error: 'GM Actions are off.' } }
      : bridge(call);
  await expect(fast).toBeEnabled();
  await fast.click();
  await expect(
    toast(page, 'GM Actions are off. Start session or the header Turn on button turns them on.')
  ).toBeVisible();
  const preflight = page.getByRole('dialog', { name: '✈ Pre-flight' });
  await expect(preflight).toBeVisible();
  // The page takes the server's word: GM Actions show as off until Turn on for tonight turns them on.
  await expect(preflight.locator('#ready-switches')).toHaveText('○ GM Actions');
  await page.route('**/api/session/switches', route =>
    route.fulfill({
      json: {
        ok: true,
        switches: null,
        gmActionsEnabled: true,
        gmActionsChanged: true,
      } satisfies SessionSwitchesPostBody,
    })
  );
  await preflight.locator('#btn-ready').click();
  await expect(toast(page, '✓ Turn on for tonight. Turned on: GM Actions')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preflight).toBeHidden();

  // A destructive plan asks in the confirm window first; Cancel applies nothing.
  answer = (call): ToolAnswer =>
    call.name === 'plan-party-change'
      ? ok({
          ...PLAN,
          risk: 'destructive',
          summary: 'Travel pace set to Fast',
          diff: [{ text: 'Pace: Normal to Fast' }],
        })
      : bridge(call);
  const before = calls.length;
  await expect(fast).toBeEnabled();
  await fast.click();
  const confirm = page.getByRole('dialog', { name: 'Destructive action' });
  await expect(confirm.locator('.change-diff li')).toHaveText(['Pace: Normal to Fast']);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await expect(fast).toBeEnabled();
  expect(names(calls.slice(before))).toEqual(['plan-party-change']);
  // The button was disabled when the window opened; focus goes back to it, not the page body.
  await expect(fast).toBeFocused();
});

test('after the confirm window, the drawer holds focus until the button is back', async ({
  page,
}) => {
  await fakeStream(page, gmActions(true));
  const calls = await fakeTools(page, call =>
    call.name === 'plan-party-change'
      ? ok({ ...PLAN, risk: 'destructive', summary: 'Travel pace set to Fast', diff: [] })
      : bridge(call)
  );
  // The apply waits until released, so the change is still running when the window closes.
  let release!: () => void;
  const released = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route('**/api/tool', async (route: Route): Promise<void> => {
    const call = route.request().postDataJSON() as ToolCall;
    if (call.name !== 'apply-planned-change') return route.fallback();
    await released;
    return route.fallback();
  });
  const drawer = await openParty(page);
  const fast = drawer.locator('#party-pace').getByRole('button', { name: 'Fast' });

  await fast.click();
  const confirm = page.getByRole('dialog', { name: 'Destructive action' });
  await confirm.getByRole('checkbox').check();
  await confirm.getByRole('button', { name: 'Run destructive action' }).click();
  await expect(confirm).toBeHidden();
  await expect(fast).toBeDisabled();
  await expect(drawer).toBeFocused();

  release();
  await expect(toast(page, '✓ Applied: Travel pace set to Fast')).toBeVisible();
  await expect(fast).toBeFocused();
  expect(names(calls)).toContain('apply-planned-change');
});

test('Open shows the actor in Foundry; Escape closes the drawer', async ({ page }) => {
  await fakeStream(page, []);
  let openFails = false;
  const calls = await fakeTools(page, call => {
    if (call.name !== 'open-in-foundry') return ok(STATE);
    return openFails
      ? { status: 422, json: { ok: false, error: 'No such actor' } }
      : ok({ opened: true });
  });
  const drawer = await openParty(page);
  const rows = drawer.locator('.party-member');

  await rows.nth(1).getByRole('button', { name: 'Open' }).click();
  await expect(toast(page, 'Opened in Foundry')).toBeVisible();
  expect(calls.at(-1)).toEqual({ name: 'open-in-foundry', args: { uuid: 'Actor.a2' } });
  await expect(page.locator('.toast-stack .toast')).toHaveCount(0, { timeout: 8000 });

  openFails = true;
  await rows.nth(0).getByRole('button', { name: 'Open' }).click();
  await expect(toast(page, '✗ Open in Foundry: No such actor')).toBeVisible();

  // The toast is the top Radix layer, but Escape goes to the drawer and the toast stays.
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toast(page, '✗ Open in Foundry: No such actor')).toBeVisible();
  await expect(page.locator('.drawer-backdrop')).toHaveCount(0);
});

test('the roll bar says who still owes a roll and who rolled what', async ({ page }) => {
  const row = (id: string, name: string, sentAt: number, extra: object = {}): object => ({
    id,
    sentAt,
    label: 'Wisdom Saving Throw (Private)',
    isPublic: false,
    targetName: name,
    actorId: id,
    userId: id,
    status: 'sent',
    ...extra,
  });
  const now = Date.now();
  await fakeStream(page, [
    ...gmActions(true),
    {
      event: 'rolls',
      data: {
        rows: [
          row('c', 'Tom', now - 1000),
          row('b', 'Ivarro', now - 2000, { status: 'rolled', total: 17 }),
          row('a', 'Ilvara', now - 3000),
        ],
      },
    },
  ]);
  await fakeTools(page, bridge);
  const drawer = await openParty(page);
  const status = drawer.getByTestId('roll-status');
  await expect(status).toContainText('Wisdom Saving Throw: waiting for 2 of 3');
  await expect(status).toContainText('Ivarro rolled 17');
  await expect(status).toContainText('Tom: waiting');
});

test('the Party group and the notice DC are remembered for the next visit in this browser', async ({
  page,
}) => {
  await fakeStream(page, []);
  const other = {
    ...GROUP,
    actorId: 'g2',
    name: 'Second',
    primary: false,
    members: [{ ...IVARRO, passives: { perception: 16, investigation: 12, insight: 10 } }],
  };
  const state = {
    ...STATE,
    groups: [
      {
        ...GROUP,
        members: [{ ...ILVARA, passives: { perception: 13, investigation: 9, insight: null } }],
      },
      other,
    ],
  };
  await fakeTools(page, call => (call.name === 'get-party' ? ok(state) : ok({})));
  let drawer = await openParty(page);
  await drawer.getByLabel('Party group').selectOption('g2');
  await drawer.getByLabel('Notice DC').fill('14');
  await expect(drawer.getByLabel('Notice DC')).toHaveValue('14');

  await page.reload();
  drawer = await openParty(page);
  await expect(drawer.getByLabel('Party group')).toHaveValue('g2');
  await expect(drawer.getByLabel('Notice DC')).toHaveValue('14');
});

const rollRow = (id: string, name: string, sentAt: number, extra: object = {}): object => ({
  id,
  sentAt,
  label: 'Wisdom Saving Throw (Private)',
  isPublic: false,
  targetName: name,
  actorId: id,
  userId: id,
  status: 'sent',
  ...extra,
});

test('Nudge sends one chat line, then reads "Nudge sent" and is disabled', async ({ page }) => {
  const now = Date.now();
  await fakeStream(page, [
    ...gmActions(true),
    {
      event: 'rolls',
      data: {
        rows: [
          rollRow('b', 'Ivarro', now - 6 * 60 * 1000, { status: 'rolled', total: 17 }),
          rollRow('a', 'Ilvara', now - 6 * 60 * 1000),
        ],
      },
    },
  ]);
  const calls = await fakeTools(page, call =>
    call.name === 'send-chat-message' ? ok({ success: true }) : bridge(call)
  );
  const drawer = await openParty(page);

  await drawer.getByRole('button', { name: 'Nudge Ilvara in chat' }).click();
  await expect(drawer.getByRole('button', { name: 'Nudge sent' })).toBeDisabled();
  const sent = calls.filter(c => c.name === 'send-chat-message');
  expect(sent.map(c => (c.args as { message: string }).message)).toEqual([
    'Still waiting for Ilvara: Wisdom Saving Throw.',
  ]);
});

test('Post results to chat shows once everyone has rolled and posts once', async ({ page }) => {
  const now = Date.now();
  await fakeStream(page, [
    ...gmActions(true),
    {
      event: 'rolls',
      data: {
        rows: [
          rollRow('b', 'Ivarro', now - 2000, { status: 'rolled', total: 17 }),
          rollRow('a', 'Ilvara', now - 3000, { status: 'rolled', total: 9 }),
        ],
      },
    },
  ]);
  const calls = await fakeTools(page, call =>
    call.name === 'send-chat-message' ? ok({ success: true }) : bridge(call)
  );
  const drawer = await openParty(page);

  await drawer.getByRole('button', { name: 'Post results to chat' }).click();
  await expect(drawer.getByRole('button', { name: 'Posted to chat' })).toBeDisabled();
  expect(calls.filter(c => c.name === 'send-chat-message')).toHaveLength(1);
});
