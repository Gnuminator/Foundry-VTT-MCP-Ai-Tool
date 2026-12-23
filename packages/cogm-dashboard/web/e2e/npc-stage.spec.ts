// NPC on stage from the button (3.4): the tool is a write, so the server refuses it without the
// confirm flag. The fake here answers 412 the same way, so a button that forgets the flag fails.
import { expect, test } from '@playwright/test';

import {
  GM_TOKEN,
  fakeCommonRoutes,
  fakeStream,
  fakeTools,
  ok,
  toast,
  type ToolCall,
} from './support';

function stage(call: ToolCall): { status?: number; json: unknown } {
  if (call.name === 'list-ref-choices') {
    return ok({ choices: [{ id: 'a-hrafne', name: 'Hrafne', detail: 'NPC' }] });
  }
  if (call.name === 'set-npc-on-stage') {
    if (call.confirm !== true) {
      return {
        status: 412,
        json: { code: 'confirm-required', mutates: 'write', error: 'Confirmation required.' },
      };
    }
    return ok({
      onStage: call.args['clear']
        ? null
        : { actorId: 'a-hrafne', name: 'Hrafne', nameShown: false },
    });
  }
  return ok({});
}

test('putting an NPC on stage and taking them off works from the buttons', async ({ page }) => {
  await fakeCommonRoutes(page);
  await fakeStream(page, [{ event: 'settings', data: { gmActionsEnabled: true } }]);
  const calls = await fakeTools(page, stage);
  await page.goto(`/?token=${GM_TOKEN}&live=1`);

  const card = page.locator('#npc-stage');
  await card.getByLabel('Find an NPC by name').fill('Hra');
  await card.getByRole('button', { name: 'Hrafne' }).click();
  await expect(card).toContainText('Speaking as Hrafne.');

  await card.getByRole('button', { name: 'Off stage' }).click();
  await expect(card).toContainText('Nobody on stage.');

  const sent = calls.filter(c => c.name === 'set-npc-on-stage');
  expect(sent.map(c => c.confirm)).toEqual([true, true]);
});

test('with GM Actions off the button says so and sends nothing', async ({ page }) => {
  await fakeCommonRoutes(page);
  await fakeStream(page, [{ event: 'settings', data: { gmActionsEnabled: false } }]);
  const calls = await fakeTools(page, stage);
  await page.goto(`/?token=${GM_TOKEN}&live=1`);

  await page.locator('#npc-stage').getByRole('button', { name: 'Off stage' }).click();
  await expect(toast(page, /GM Actions are off/)).toBeVisible();
  expect(calls.filter(c => c.name === 'set-npc-on-stage')).toEqual([]);
});
