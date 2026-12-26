// The After a paper night drawer: what the GM typed stays while the page is open (closing the
// drawer, a reload that fails) until the sync for that character is applied. The sheets and the
// bridge are faked; nothing here needs a world.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { PAPER_PLAN, PAPER_SHEETS } from '../src/storybook/fixtures/paper';

import { GM_TOKEN, fakeCommonRoutes, fakeStream, fakeTools, fromMenu, ok } from './support';

/** The sheets route (failing while `state.fail`) and the two calls a sync makes. */
async function setup(page: Page): Promise<{ fail: boolean }> {
  const state = { fail: false };
  await fakeCommonRoutes(page);
  await fakeStream(page, [{ event: 'settings', data: { gmActionsEnabled: true } }]);
  await page.route('**/api/party-sheets', route =>
    state.fail
      ? route.fulfill({ status: 500, json: { error: 'No answer from the bridge' } })
      : route.fulfill({ json: PAPER_SHEETS })
  );
  await fakeTools(page, call =>
    call.name === 'plan-paper-sync'
      ? ok(PAPER_PLAN)
      : ok({ changeId: 'chg-1', summary: 'Paper sync', mode: 'apply', risk: 'write' })
  );
  return state;
}

async function open(page: Page): Promise<Locator> {
  await fromMenu(page, 'btn-paper');
  const drawer = page.getByRole('dialog', { name: '📝 After a paper night' });
  await expect(drawer.locator('[data-sheet]')).toHaveCount(2);
  return drawer;
}

const hp = (drawer: Locator, id: string): Locator =>
  drawer.locator(`[data-sheet="${id}"]`).getByRole('textbox', { name: /^HP \(max/ });

test('typed numbers survive Escape and a click beside the drawer', async ({ page }) => {
  await setup(page);
  await page.goto(`/next/?token=${GM_TOKEN}`);
  const drawer = await open(page);
  await hp(drawer, 'a1').fill('12');
  await hp(drawer, 'a2').fill('9');

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await open(page);
  await expect(hp(drawer, 'a1')).toHaveValue('12');

  await page.locator('.drawer-backdrop').click({ position: { x: 5, y: 5 } });
  await expect(drawer).toBeHidden();
  await open(page);
  await expect(hp(drawer, 'a1')).toHaveValue('12');
  await expect(hp(drawer, 'a2')).toHaveValue('9');
});

test('a reload that fails keeps the cards and what was typed', async ({ page }) => {
  const state = await setup(page);
  await page.goto(`/next/?token=${GM_TOKEN}`);
  const drawer = await open(page);
  await hp(drawer, 'a2').fill('9');

  state.fail = true;
  await drawer.getByRole('button', { name: '↻ Refresh' }).click();
  await expect(drawer.getByRole('alert')).toContainText("Couldn't reload the sheets");
  await expect(hp(drawer, 'a2')).toHaveValue('9');
});

test('an applied sync forgets that character and keeps the other', async ({ page }) => {
  await setup(page);
  await page.goto(`/next/?token=${GM_TOKEN}`);
  const drawer = await open(page);
  await hp(drawer, 'a1').fill('12');
  await hp(drawer, 'a2').fill('9');

  const card = drawer.locator('[data-sheet="a1"]');
  await card.getByRole('button', { name: 'Plan 1 change' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm action' });
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(card).toContainText('Applied:');

  await drawer.locator('[data-track="dash.paper.close"]').click();
  await expect(drawer).toBeHidden();
  await open(page);
  // The faked sheet never changes, so Foundry's value shows again only if the draft is gone.
  await expect(hp(drawer, 'a1')).toHaveValue('20');
  await expect(hp(drawer, 'a2')).toHaveValue('9');
});
