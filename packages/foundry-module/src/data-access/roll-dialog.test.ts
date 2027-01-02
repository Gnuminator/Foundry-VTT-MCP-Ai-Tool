import { afterEach, describe, expect, it, vi } from 'vitest';
import { untilDialog } from './roll-dialog.js';

class RollConfigurationDialog {
  constructor(public config: { subject: unknown }) {}
}
class AttackRollConfigurationDialog extends RollConfigurationDialog {}

const open = new Map<number, object>();
const show = (dialog: object): void => void open.set(open.size, dialog);
const mine = { uuid: 'Actor.a.Item.i.Activity.x', actor: { uuid: 'Actor.a' } };

function stubFoundry(): void {
  vi.stubGlobal('foundry', { applications: { instances: open } });
}

const never = new Promise<string>(() => {});
const fast = { pollMs: 5, graceMs: 20 };

afterEach(() => {
  open.clear();
  vi.unstubAllGlobals();
});

describe('untilDialog', () => {
  it('returns the value of a roll that answers', async () => {
    stubFoundry();
    await expect(untilDialog(Promise.resolve('rolled'), 'Actor.a', fast)).resolves.toEqual({
      state: 'done',
      value: 'rolled',
    });
  });

  it('reports waiting when a new dialog for the actor keeps the roll pending', async () => {
    stubFoundry();
    let press: (v: string) => void = () => {};
    const roll = new Promise<string>(resolve => (press = resolve));
    setTimeout(() => show(new AttackRollConfigurationDialog({ subject: mine })), 10);
    const out = await untilDialog(roll, 'Actor.a', fast);
    expect(out.state).toBe('waiting');
    press('pressed');
    if (out.state === 'waiting') await expect(out.rest).resolves.toBe('pressed');
  });

  it('ignores dialogs of another actor and ones already open', async () => {
    stubFoundry();
    show(new AttackRollConfigurationDialog({ subject: mine }));
    const other = { uuid: 'Actor.b.Item.i', actor: { uuid: 'Actor.b' } };
    setTimeout(() => show(new AttackRollConfigurationDialog({ subject: other })), 5);
    const out = await untilDialog(never, 'Actor.a', { ...fast, maxMs: 60 });
    expect(out.state).toBe('slow');
  });

  it('passes a failed roll on', async () => {
    stubFoundry();
    await expect(untilDialog(Promise.reject(new Error('boom')), 'Actor.a', fast)).rejects.toThrow(
      'boom'
    );
  });

  it('just waits when Foundry has no application registry', async () => {
    await expect(untilDialog(Promise.resolve(1), 'Actor.a')).resolves.toEqual({
      state: 'done',
      value: 1,
    });
  });
});
