import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  DISMISS_SOCKET_TYPE,
  SUMMON_OF_FLAG,
  dismissSummon,
  installMoveException,
  isRestore,
  turnActorId,
  turnCombatant,
  withSummonTurnEvent,
  mayMoveOnOwnersTurn,
  onCreateCombatant,
  onCreateToken,
  passOverSummons,
  rollWithoutSummons,
  sharesTurn,
  sortWithSummons,
  summonerOf,
  syncCombat,
  syncSummon,
} from './summons.js';
import { MODULE_ID } from './constants.js';

type Combat = Parameters<typeof passOverSummons>[0];
type Combatant = Combat['turns'][number];

const jorr = { id: 'jorr', uuid: 'Actor.jorr', name: 'Jorr Thistlebottom', type: 'character' };
const npc = { id: 'npc', uuid: 'Actor.npc', name: 'Lich', type: 'npc' };

function cannonActor(
  hp = 15,
  origin = 'Actor.jorr.Item.cannon'
): NonNullable<Parameters<typeof summonerOf>[0]> {
  return {
    id: 'cannon',
    uuid: 'Scene.s.Token.t1.Actor.cannon',
    name: 'Eldritch Cannon',
    type: 'npc',
    flags: { dnd5e: { summon: { origin } } },
    system: { attributes: { hp: { value: hp, max: 15 } } },
  };
}

function itemOf(uuid: string): { actor: unknown } | null {
  if (uuid.startsWith('Actor.jorr')) return { actor: jorr };
  return uuid.startsWith('Actor.npc') ? { actor: npc } : null;
}

beforeEach(() => {
  vi.stubGlobal('fromUuidSync', itemOf);
});

afterEach(() => vi.unstubAllGlobals());

function row(id: string, initiative: number | null, extra: Partial<Combatant> = {}): Combatant {
  return {
    id,
    name: id,
    initiative,
    tokenId: `token-${id}`,
    sceneId: 's',
    actor: { id, uuid: `Actor.${id}`, name: id },
    update: vi.fn(() => Promise.resolve()),
    ...extra,
  };
}

function summonRow(id: string, ownerId: string, extra: Partial<Combatant> = {}): Combatant {
  return row(id, 10, { flags: { [MODULE_ID]: { [SUMMON_OF_FLAG]: ownerId } }, ...extra });
}

type Create = (type: string, data: unknown[]) => Promise<unknown>;
type Delete = (type: string, ids: string[]) => Promise<unknown>;
type FakeCombat = Combat & {
  createEmbeddedDocuments: Mock<Create>;
  deleteEmbeddedDocuments: Mock<Delete>;
};

function fight(rows: Combatant[], extra: Partial<Combat> = {}): FakeCombat {
  const list = [...rows];
  const create = vi.fn<Create>((_type, data) => {
    for (const d of data as Combatant[]) {
      list.push(row(`new${list.length}`, d.initiative, { ...d, parent: combat }));
    }
    return Promise.resolve();
  });
  const remove = vi.fn<Delete>((_type, ids) => {
    for (const id of ids) {
      const at = list.findIndex(r => r.id === id);
      list.splice(at, 1);
    }
    return Promise.resolve();
  });
  const combat: FakeCombat = {
    id: 'c',
    scene: { id: 's' },
    started: true,
    round: 2,
    turn: 0,
    turns: list,
    settings: {},
    combatants: Object.assign(
      { [Symbol.iterator]: () => list[Symbol.iterator]() },
      { get: (id: string) => list.find(r => r.id === id) }
    ),
    ...extra,
    createEmbeddedDocuments: create,
    deleteEmbeddedDocuments: remove,
  };
  for (const r of list) r.parent = combat;
  return combat;
}

const byInitiative = (a: Combatant, b: Combatant): number =>
  (b.initiative ?? -99) - (a.initiative ?? -99);

const sorted = (rows: Combatant[]): string[] =>
  [...rows].sort(sortWithSummons(byInitiative)).map(r => r.id);

describe('summonerOf', () => {
  it('names the player character whose item made the summon', () => {
    expect(summonerOf(cannonActor())).toBe(jorr);
  });

  it('ignores an NPC summoner and a plain actor', () => {
    expect(summonerOf(cannonActor(15, 'Actor.npc.Item.x'))).toBeNull();
    expect(summonerOf({ id: 'a', uuid: 'Actor.a', name: 'a' })).toBeNull();
  });
});

describe('sortWithSummons', () => {
  it('puts a summon right under its owner, above a tie', () => {
    const rows = [
      row('gideon', 14),
      summonRow('cannon', 'jorr', { initiative: 1 }),
      row('specter', 10),
      row('jorr', 10),
    ];
    fight(rows);
    expect(sorted(rows)).toEqual(['gideon', 'jorr', 'cannon', 'specter']);
  });

  it('leaves a summon whose owner left where initiative puts it', () => {
    const rows = [summonRow('cannon', 'gone', { initiative: 20 }), row('jorr', 10)];
    fight(rows);
    expect(sorted(rows)).toEqual(['cannon', 'jorr']);
  });
});

describe('passOverSummons', () => {
  const rows = (): Combatant[] => [
    row('gideon', 14),
    row('jorr', 10),
    summonRow('cannon', 'jorr'),
    row('specter', 9),
  ];

  it('steps over the summon going forward and back', () => {
    const combat = fight(rows());
    const forward = { round: 2, turn: 2 };
    expect(passOverSummons(combat, forward, { direction: 1 })).toBe(true);
    expect(forward).toEqual({ round: 2, turn: 3 });
    const back = { round: 2, turn: 2 };
    passOverSummons(combat, back, { direction: -1 });
    expect(back).toEqual({ round: 2, turn: 1 });
  });

  it('starts the next round when the summon is last', () => {
    const combat = fight([row('gideon', 14), row('jorr', 10), summonRow('cannon', 'jorr')], {
      getTimeDelta: () => 6,
    });
    const data = { round: 2, turn: 2 };
    const options = { direction: 1, worldTime: { delta: 0 } };
    passOverSummons(combat, data, options);
    expect(data).toEqual({ round: 3, turn: 0 });
    expect(options.worldTime.delta).toBe(6);
  });

  it('also skips a defeated row when the fight skips the defeated', () => {
    const list = [...rows().slice(0, 3), row('specter', 9, { isDefeated: true })];
    const combat = fight(list, { settings: { skipDefeated: true } });
    const data = { round: 2, turn: 2 };
    passOverSummons(combat, data, { direction: 1 });
    expect(data).toEqual({ round: 3, turn: 0 });
  });

  it('leaves a turn that is not on a summon', () => {
    const combat = fight(rows());
    const data = { round: 2, turn: 3 };
    expect(passOverSummons(combat, data, { direction: 1 })).toBe(false);
    expect(data.turn).toBe(3);
    expect(sharesTurn(combat.turns[2])).toBe(true);
  });
});

describe('the move exception', () => {
  const token = (isOwner: boolean): Parameters<typeof mayMoveOnOwnersTurn>[0] => ({
    id: 't1',
    name: 'Eldritch Cannon',
    isOwner,
    actor: cannonActor(),
  });

  function turnOf(actor: unknown): void {
    vi.stubGlobal('game', { combat: { started: true, combatant: { actor } } });
  }

  it('lets the owner move the summon on the owner’s turn only', () => {
    turnOf(jorr);
    expect(mayMoveOnOwnersTurn(token(true))).toBe(true);
    expect(mayMoveOnOwnersTurn(token(false))).toBe(false);
    turnOf({ uuid: 'Actor.specter' });
    expect(mayMoveOnOwnersTurn(token(true))).toBe(false);
  });

  it('never lets an ordinary token through', () => {
    turnOf(jorr);
    expect(mayMoveOnOwnersTurn({ id: 't', name: 'x', isOwner: true, actor: npc })).toBe(false);
  });

  it('wraps only Not Your Turn’s hook, once', () => {
    let calls = 0;
    const theirs = (_token: unknown): boolean => {
      // NotYourTurn settings are read here
      calls += 1;
      return false;
    };
    const other = (_token: unknown): boolean => true;
    const entries = [{ fn: theirs }, { fn: other }];
    vi.stubGlobal('Hooks', { events: { preMoveToken: entries } });
    expect(installMoveException()).toBe(true);
    installMoveException();
    expect(entries[1]?.fn).toBe(other);
    turnOf(jorr);
    expect(entries[0]?.fn(token(true))).toBeUndefined();
    expect(calls).toBe(0);
    turnOf({ uuid: 'Actor.specter' });
    expect(entries[0]?.fn(token(true))).toBe(false);
    expect(calls).toBe(1);
  });
});

type SummonToken = Parameters<typeof syncSummon>[0];

function summonToken(hp = 15, flags: SummonToken['flags'] = {}): SummonToken {
  return {
    id: 't1',
    name: 'Eldritch Cannon',
    hidden: false,
    actor: cannonActor(hp),
    parent: { id: 's' },
    flags,
    update: vi.fn(() => Promise.resolve()),
  };
}

const jorrRow = (): Combatant => row('jorr', 12, { actor: jorr });

describe('syncSummon', () => {
  it('adds the summon under its owner with the owner’s initiative', async () => {
    const combat = fight([jorrRow()]);
    await syncSummon(summonToken(), { add: true, combats: [combat] });
    expect(combat.createEmbeddedDocuments).toHaveBeenCalledWith('Combatant', [
      expect.objectContaining({
        tokenId: 't1',
        initiative: 12,
        name: 'Eldritch Cannon (Jorr)',
        flags: { [MODULE_ID]: { [SUMMON_OF_FLAG]: 'jorr' } },
      }),
    ]);
  });

  it('adds nothing without an owner in the fight, or without add', async () => {
    const without = fight([row('gideon', 5)]);
    await syncSummon(summonToken(), { add: true, combats: [without] });
    const removed = fight([jorrRow()]);
    await syncSummon(summonToken(), { combats: [removed] });
    expect(without.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(removed.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('follows the owner’s initiative and claims a row added by hand', async () => {
    const byHand = row('cannon', 3, { tokenId: 't1' });
    const combat = fight([jorrRow(), byHand]);
    await syncSummon(summonToken(), { combats: [combat] });
    expect(byHand.update).toHaveBeenCalledWith(
      expect.objectContaining({
        initiative: 12,
        [`flags.${MODULE_ID}.${SUMMON_OF_FLAG}`]: 'jorr',
      })
    );
  });

  it('leaves the tracker at 0 hit points and comes back when healed', async () => {
    const combat = fight([jorrRow(), summonRow('cannon', 'jorr', { tokenId: 't1' })]);
    await syncSummon(summonToken(0), { combats: [combat] });
    expect(combat.deleteEmbeddedDocuments).toHaveBeenCalledWith('Combatant', ['cannon']);
    const healed = summonToken(5, { [MODULE_ID]: { summonDowned: true } });
    await syncSummon(healed, { combats: [combat] });
    expect(combat.createEmbeddedDocuments).toHaveBeenCalled();
  });

  it('leaves the rows of an undone token delete to the undo', async () => {
    const combat = fight([jorrRow()]);
    vi.stubGlobal('game', { user: { isActiveGM: true }, combats: [combat] });
    await onCreateToken(summonToken(), { [MODULE_ID]: { changeMode: 'undo' } });
    expect(combat.createEmbeddedDocuments).not.toHaveBeenCalled();
    await onCreateToken(summonToken(), {});
    expect(combat.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it('keeps one row when a token has several', async () => {
    const byHand = row('hand', 3, { tokenId: 't1' });
    const combat = fight([
      jorrRow(),
      byHand,
      summonRow('a', 'jorr', { tokenId: 't1' }),
      summonRow('b', 'jorr', { tokenId: 't1' }),
    ]);
    await syncSummon(summonToken(), { combats: [combat] });
    expect(combat.deleteEmbeddedDocuments).toHaveBeenCalledWith('Combatant', ['hand', 'b']);
  });

  it('keeps the restored row over one added while the undo ran', async () => {
    const restored = summonRow('old', 'jorr', { tokenId: 't1', actor: cannonActor() });
    const combat = fight([jorrRow(), summonRow('added', 'jorr', { tokenId: 't1' }), restored]);
    vi.stubGlobal('game', { user: { isActiveGM: true } });
    await onCreateCombatant(restored, { [MODULE_ID]: { restore: true } });
    expect(combat.deleteEmbeddedDocuments).toHaveBeenCalledWith('Combatant', ['added']);
  });

  it('brings only the joining owner’s summons', async () => {
    const combat = fight([jorrRow()]);
    vi.stubGlobal('game', { scenes: [{ id: 's', tokens: [summonToken()] }] });
    await syncCombat(combat, { add: true, owner: { id: 'x', uuid: 'Actor.x', name: 'x' } });
    expect(combat.createEmbeddedDocuments).not.toHaveBeenCalled();
    await syncCombat(combat, { add: true, owner: jorr });
    expect(combat.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });
});

describe('rollWithoutSummons', () => {
  it('leaves summons out of the rolled ids and passes the options on', () => {
    const combat = fight([jorrRow(), summonRow('s1', 'jorr'), row('wolf', 3)]);
    const base = vi.fn();
    rollWithoutSummons(base).call(combat, ['jorr', 's1', 'wolf'], { updateTurn: false });
    expect(base).toHaveBeenCalledWith(['jorr', 'wolf'], { updateTurn: false });
    rollWithoutSummons(base).call(combat, 's1');
    expect(base).toHaveBeenLastCalledWith([]);
  });
});

describe('a summon and its owner’s turns', () => {
  const summonActor = { id: 'cannon', uuid: 'Actor.cannon', name: 'Cannon' };
  const rows = (): Combatant[] => [jorrRow(), summonRow('s1', 'jorr', { actor: summonActor })];

  it('gives the owner’s combatant and actor for a summon only', () => {
    const combat = fight(rows());
    const [owner, summon] = Array.from(combat.combatants);
    summon.parent = combat;
    expect(turnCombatant(summon)).toBe(owner);
    expect(turnCombatant(owner)).toBe(owner);
    expect(turnActorId(combat, 'cannon')).toBe('jorr');
    expect(turnActorId(combat, 'jorr')).toBe('jorr');
  });

  it('runs the summon’s turn recoveries with the owner’s turn', async () => {
    const recover = vi.fn(() => Promise.resolve());
    const combat = fight([
      jorrRow(),
      summonRow('s1', 'jorr', { recoverCombatUses: recover }),
      row('wolf', 3, { recoverCombatUses: recover }),
    ]);
    const base = vi.fn(() => Promise.resolve());
    await withSummonTurnEvent(base, 'turnStart').call(combat, jorrRow());
    expect(base).toHaveBeenCalledOnce();
    expect(recover).toHaveBeenCalledExactlyOnceWith(['turnStart']);
  });

  it('recovers a summon once, though its passed-over row raises events too', async () => {
    const periods: string[] = [];
    const combat = fight([
      jorrRow(),
      summonRow('s1', 'jorr', {
        recoverCombatUses: p => {
          periods.push(...p);
          return Promise.resolve();
        },
      }),
      row('wolf', 3),
    ]);
    for (const period of ['turnStart', 'turnEnd'] as const) {
      const wrapped = withSummonTurnEvent(async c => {
        await c.recoverCombatUses?.([period]);
      }, period);
      for (const c of Array.from(combat.combatants)) await wrapped.call(combat, c);
    }
    expect(periods).toEqual(['turnStart', 'turnEnd']);
  });

  it('knows an undo from an ordinary create', () => {
    expect(isRestore({ [MODULE_ID]: { changeMode: 'apply', restore: true } })).toBe(true);
    expect(isRestore({ [MODULE_ID]: { changeMode: 'undo' } })).toBe(true);
    expect(isRestore({ [MODULE_ID]: { changeMode: 'rollback' } })).toBe(true);
    expect(isRestore({ [MODULE_ID]: { changeMode: 'apply' } })).toBe(false);
    expect(isRestore(undefined)).toBe(false);
  });
});

describe('dismissSummon', () => {
  function world(owns: boolean, activeGM = true): ReturnType<typeof vi.fn> {
    const del = vi.fn(() => Promise.resolve());
    const owner = { ...jorr, testUserPermission: (): boolean => owns };
    vi.stubGlobal('fromUuidSync', (_uuid: string): { actor: unknown } => ({ actor: owner }));
    const token = { id: 't1', actor: cannonActor(), delete: del };
    vi.stubGlobal('game', {
      user: { isActiveGM: activeGM },
      users: { get: () => ({ id: 'ask' }) },
      scenes: { get: (): unknown => ({ tokens: { get: (): unknown => token } }) },
    });
    return del;
  }
  const message = { type: DISMISS_SOCKET_TYPE, sceneId: 's', tokenId: 't1' };

  it('deletes the token for the summoner’s owner', async () => {
    const del = world(true);
    expect(await dismissSummon(message, 'ask')).toBe(true);
    expect(del).toHaveBeenCalled();
  });

  it('refuses anyone else, and only the active GM acts', async () => {
    const refused = world(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await dismissSummon(message, 'other');
    expect(refused).not.toHaveBeenCalled();
    const passive = world(true, false);
    await dismissSummon(message, 'ask');
    expect(passive).not.toHaveBeenCalled();
  });

  it('leaves other socket messages alone', async () => {
    expect(await dismissSummon({ type: 'other' }, 'ask')).toBe(false);
  });
});
