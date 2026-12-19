/**
 * Guarded-write executor, document type by document type: the create, update and delete of each
 * type through `applyGuardedOps`, and the undo of each through the inverse ops. One table drives
 * Scene, Combat, Combatant, JournalEntryPage, Wall, Region, Playlist and Folder. The Macro rules
 * (what a plan may write into a Macro) are pinned at their two call sites in guarded-write.ts.
 *
 * The shared Foundry mock resolves no uuids, so this file keeps the same small document registry
 * guarded-write.test.ts uses, cut down to what these types need.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestWorld, type TestWorld } from '../test-support/foundry-mock/index.js';
import { registerGuardedFeature, resetGuardedFeaturesForTests } from '../guarded-features.js';
import { expectedAfterApply } from '@gnuminator/shared';
import {
  applyGuardedOps,
  inverseOf,
  resetGuardedOutcomes,
  snapshotGuardedOps,
  type GuardedApplyRequest,
  type GuardedApplyResult,
  type GuardedOp,
} from './guarded-write.js';

const MODULE_ID = 'foundry-mcp-bridge';
const FEATURE = 'test-feature';
const MACRO_FEATURE = 'macro-forge';
const g = globalThis as any;

// ---------------------------------------------------------------------------
// In-test document registry
// ---------------------------------------------------------------------------

/** Where an embedded type sits in its parent's source. */
const EMBEDDED_KEYS: Record<string, string> = {
  Combatant: 'combatants',
  JournalEntryPage: 'pages',
  Wall: 'walls',
  Region: 'regions',
};

let registry: Map<string, FakeDoc>;
let clock: number;
let idSeq: number;

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

class FakeDoc {
  source: Record<string, any>;

  constructor(
    readonly documentName: string,
    data: Record<string, any>,
    readonly parent: FakeDoc | null = null
  ) {
    this.source = clone(data);
    this.source._id ??= `id${String((idSeq += 1)).padStart(14, '0')}`;
    this.source._stats = { ...(this.source._stats ?? {}), modifiedTime: (clock += 1) };
    registry.set(this.uuid, this);
  }

  get id(): string {
    return this.source._id;
  }
  get uuid(): string {
    const own = `${this.documentName}.${this.id}`;
    return this.parent ? `${this.parent.uuid}.${own}` : own;
  }
  get name(): unknown {
    return this.source.name;
  }

  toObject(): Record<string, any> {
    return clone(this.source);
  }

  update(changes: Record<string, unknown>): Promise<this> {
    for (const [path, value] of Object.entries(changes)) {
      const parts = path.split('.');
      const last = parts.pop()!;
      let node = this.source;
      for (const key of parts) node = node[key] ??= {};
      if (g._del !== undefined && value === g._del) delete node[last];
      else node[last] = clone(value);
    }
    this.source._stats.modifiedTime = clock += 1;
    return Promise.resolve(this);
  }

  delete(): Promise<this> {
    for (const uuid of [...registry.keys()]) {
      if (uuid === this.uuid || uuid.startsWith(`${this.uuid}.`)) registry.delete(uuid);
    }
    const list = this.parent?.source[EMBEDDED_KEYS[this.documentName] ?? ''];
    if (Array.isArray(list)) {
      this.parent!.source[EMBEDDED_KEYS[this.documentName]] = list.filter(
        (entry: Record<string, any>) => entry._id !== this.id
      );
    }
    return Promise.resolve(this);
  }

  createEmbeddedDocuments(
    type: string,
    dataArray: Record<string, any>[],
    operation: { keepId?: boolean } = {}
  ): Promise<FakeDoc[]> {
    return Promise.resolve(dataArray.map(data => makeDoc(type, data, this, operation)));
  }
}

function makeDoc(
  documentName: string,
  data: Record<string, any>,
  parent: FakeDoc | null = null,
  operation: { keepId?: boolean } = {}
): FakeDoc {
  const copy = clone(data);
  if (!operation.keepId) delete copy._id;
  if (parent) (parent.source[EMBEDDED_KEYS[documentName] ?? 'items'] ??= []).push(copy);
  return new FakeDoc(documentName, copy, parent);
}

function fakeDocumentClass(documentName: string): {
  documentClass: { create: (data: Record<string, any>, op?: { keepId?: boolean }) => Promise<any> };
} {
  return {
    documentClass: {
      create: (data, operation = {}) =>
        Promise.resolve(makeDoc(documentName, data, null, operation)),
    },
  };
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let world: TestWorld;
let restore: () => void;

beforeEach(() => {
  world = createTestWorld();
  restore = world.install();
  registry = new Map();
  clock = 1_000;
  idSeq = 0;
  g.fromUuid = (uuid: string): Promise<FakeDoc | null> =>
    Promise.resolve(registry.get(uuid) ?? null);
  for (const name of ['Scene', 'Combat', 'JournalEntry', 'Playlist', 'Folder', 'Macro']) {
    g.CONFIG[name] = fakeDocumentClass(name);
  }
  g.game.settings.register = vi.fn();
  resetGuardedFeaturesForTests();
  registerGuardedFeature({ id: FEATURE, name: 'Test feature', hint: 'Test.' });
  registerGuardedFeature({ id: MACRO_FEATURE, name: 'Macro forge', hint: 'Test.' });
  world.setSetting(MODULE_ID, 'allowWriteOperations', true);
  world.setSetting(MODULE_ID, `feature.${FEATURE}.enabled`, true);
  world.setSetting(MODULE_ID, `feature.${MACRO_FEATURE}.enabled`, true);
  resetGuardedOutcomes();
});

afterEach(() => {
  restore();
  delete g._del;
  resetGuardedFeaturesForTests();
  vi.restoreAllMocks();
});

let changeSeq = 0;

async function request(
  ops: GuardedOp[],
  overrides: Partial<GuardedApplyRequest> = {}
): Promise<GuardedApplyRequest> {
  return {
    changeId: `chg-${(changeSeq += 1)}`,
    feature: FEATURE,
    mode: 'apply',
    summary: 'Test change',
    ops,
    expected: await snapshotGuardedOps(ops),
    ...overrides,
  };
}

/** The undo request the backend builds: inverse ops, expected = what the apply recorded. */
function undoRequest(applied: GuardedApplyResult): GuardedApplyRequest {
  const results = [...applied.results].reverse();
  return {
    changeId: `undo-${applied.changeId}`,
    feature: FEATURE,
    mode: 'undo',
    summary: 'Undo test change',
    ops: results.map(inverseOf),
    expected: results.map(expectedAfterApply),
  };
}

// ---------------------------------------------------------------------------
// The table: one entry per document type
// ---------------------------------------------------------------------------

interface DocType {
  documentName: string;
  /** Data for a create. */
  data: Record<string, any>;
  /** A path to update, its value in `data` and the new value. */
  path: string;
  from: unknown;
  to: unknown;
  /** The parent document to make first (embedded types), and how. */
  parent?: { documentName: string; data: Record<string, any> };
}

const TYPES: DocType[] = [
  {
    documentName: 'Scene',
    data: { name: 'Courtyard', width: 4000, height: 3000, darkness: 0 },
    path: 'darkness',
    from: 0,
    to: 0.8,
  },
  {
    documentName: 'Combat',
    data: { scene: 'sc1', round: 0, turn: null, active: false },
    path: 'round',
    from: 0,
    to: 2,
  },
  {
    documentName: 'Combatant',
    data: { name: 'Wolf', initiative: null, hidden: false },
    path: 'initiative',
    from: null,
    to: 14,
    parent: { documentName: 'Combat', data: { scene: 'sc1', round: 1 } },
  },
  {
    documentName: 'JournalEntryPage',
    data: { name: 'Arrival', type: 'text', text: { content: '<p>Mist.</p>' } },
    path: 'text.content',
    from: '<p>Mist.</p>',
    to: '<p>Fog.</p>',
    parent: { documentName: 'JournalEntry', data: { name: 'Chapter 1' } },
  },
  {
    documentName: 'Wall',
    data: { c: [0, 0, 100, 0], door: 0 },
    path: 'door',
    from: 0,
    to: 1,
    parent: { documentName: 'Scene', data: { name: 'Courtyard' } },
  },
  {
    documentName: 'Region',
    data: { name: 'Trap room', color: '#ff0000', visibility: 0 },
    path: 'visibility',
    from: 0,
    to: 2,
    parent: { documentName: 'Scene', data: { name: 'Courtyard' } },
  },
  {
    documentName: 'Playlist',
    data: { name: 'Tavern', mode: 0, playing: false },
    path: 'mode',
    from: 0,
    to: 1,
  },
  {
    documentName: 'Folder',
    data: { name: 'Session 3', type: 'Actor', sorting: 'a' },
    path: 'sorting',
    from: 'a',
    to: 'm',
  },
];

describe.each(TYPES)('guarded writes of a $documentName', type => {
  const parentOf = (): FakeDoc | null =>
    type.parent ? makeDoc(type.parent.documentName, type.parent.data) : null;

  const createOp = (parent: FakeDoc | null): GuardedOp => ({
    kind: 'create',
    documentName: type.documentName,
    ...(parent ? { parentUuid: parent.uuid } : {}),
    data: clone(type.data),
  });

  const existing = (parent: FakeDoc | null): FakeDoc =>
    makeDoc(type.documentName, type.data, parent);

  it('creates it, and the undo deletes it again', async () => {
    const parent = parentOf();
    const applied = await applyGuardedOps(await request([createOp(parent)]));
    const [result] = applied.results;
    expect(result).toMatchObject({
      kind: 'create',
      documentName: type.documentName,
      parentUuid: parent?.uuid ?? null,
    });
    const created = registry.get(result.uuid)!;
    expect(created).toBeDefined();
    expect(created.source[type.path.split('.')[0]]).toEqual(
      clone(type.data)[type.path.split('.')[0]]
    );

    await applyGuardedOps(undoRequest(applied));
    expect(registry.has(result.uuid)).toBe(false);
  });

  it('updates it with the value before and after, and the undo puts the old value back', async () => {
    const parent = parentOf();
    const doc = existing(parent);
    const ops: GuardedOp[] = [
      { kind: 'update', uuid: doc.uuid, changes: { [type.path]: type.to } },
    ];
    const applied = await applyGuardedOps(await request(ops));
    expect(applied.results[0].before).toEqual([
      { path: type.path, present: true, value: type.from },
    ]);
    expect(applied.results[0].after).toEqual([{ path: type.path, present: true, value: type.to }]);
    const read = (): unknown =>
      type.path.split('.').reduce<any>((node, key) => node?.[key], doc.source);
    expect(read()).toEqual(type.to);

    await applyGuardedOps(undoRequest(applied));
    expect(read()).toEqual(type.from);
  });

  it('deletes it, and the undo brings it back under the same id and uuid', async () => {
    const parent = parentOf();
    const doc = existing(parent);
    const { uuid, id } = doc;
    const applied = await applyGuardedOps(await request([{ kind: 'delete', uuid }]));
    expect(applied.results[0]).toMatchObject({
      kind: 'delete',
      uuid,
      documentName: type.documentName,
    });
    expect(registry.has(uuid)).toBe(false);

    await applyGuardedOps(undoRequest(applied));
    const back = registry.get(uuid);
    expect(back).toBeDefined();
    expect(back!.id).toBe(id);
    expect(back!.source[type.path.split('.')[0]]).toEqual(
      clone(type.data)[type.path.split('.')[0]]
    );
  });

  it('refuses a stale undo of its update, writing nothing', async () => {
    const parent = parentOf();
    const doc = existing(parent);
    const applied = await applyGuardedOps(
      await request([{ kind: 'update', uuid: doc.uuid, changes: { [type.path]: type.to } }])
    );
    // Someone else edits the same path afterwards.
    await doc.update({ [type.path]: 'edited by hand' });
    await expect(applyGuardedOps(undoRequest(applied))).rejects.toThrow(/changed since/);
    expect(type.path.split('.').reduce<any>((node, key) => node?.[key], doc.source)).toBe(
      'edited by hand'
    );
  });
});

// ---------------------------------------------------------------------------
// Macro: the two call sites in guarded-write.ts
// ---------------------------------------------------------------------------

describe('guarded writes of a Macro', () => {
  const macroData = (command: string): Record<string, unknown> => ({
    name: 'Ring the bell',
    type: 'script',
    command,
    ownership: { default: 0 },
  });

  it('creates a harmless script macro for the macro-forge feature', async () => {
    const req = await request(
      [
        {
          kind: 'create',
          documentName: 'Macro',
          data: macroData('ui.notifications.info("Ding");'),
        },
      ],
      { feature: MACRO_FEATURE }
    );
    const applied = await applyGuardedOps(req);
    expect(registry.get(applied.results[0].uuid)).toBeDefined();
  });

  it('refuses a create with a command the feature may not write, and creates nothing', async () => {
    const spy = vi.spyOn(g.CONFIG.Macro.documentClass, 'create');
    const req = await request(
      [
        {
          kind: 'create',
          documentName: 'Macro',
          data: macroData("await fetch('https://example.com');"),
        },
      ],
      { feature: MACRO_FEATURE }
    );
    await expect(applyGuardedOps(req)).rejects.toThrow(/macro source is not allowed/);
    expect(spy).not.toHaveBeenCalled();
    expect(registry.size).toBe(0);
  });

  it('refuses a create from any other feature', async () => {
    const req = await request([
      { kind: 'create', documentName: 'Macro', data: macroData('ui.notifications.info("x");') },
    ]);
    await expect(applyGuardedOps(req)).rejects.toThrow(/only allowed for the "macro-forge"/);
    expect(registry.size).toBe(0);
  });

  it('refuses an update of a forbidden key and leaves the macro as it was', async () => {
    const macro = makeDoc('Macro', macroData('ui.notifications.info("Ding");'));
    for (const changes of [
      { command: 'fetch("https://example.com");' },
      { type: 'chat' },
      { 'ownership.default': 3 },
    ]) {
      const req = await request([{ kind: 'update', uuid: macro.uuid, changes }]);
      await expect(applyGuardedOps(req)).rejects.toThrow(
        /cannot be changed through a guarded write/
      );
    }
    expect(macro.source.command).toBe('ui.notifications.info("Ding");');
    expect(macro.source.type).toBe('script');
    expect(macro.source.ownership).toEqual({ default: 0 });
  });

  it('refuses to unset a forbidden key and leaves the macro as it was', async () => {
    const macro = makeDoc('Macro', macroData('ui.notifications.info("Ding");'));
    const req = await request([
      { kind: 'update', uuid: macro.uuid, changes: {}, unset: ['command'] },
    ]);
    await expect(applyGuardedOps(req)).rejects.toThrow(/cannot be changed through a guarded write/);
    expect(macro.source.command).toBe('ui.notifications.info("Ding");');
  });

  it('still lets a plan rename a macro, and an undo write the name back', async () => {
    const macro = makeDoc('Macro', macroData('ui.notifications.info("Ding");'));
    const renamed = await applyGuardedOps(
      await request([{ kind: 'update', uuid: macro.uuid, changes: { name: 'Bell' } }])
    );
    expect(macro.source.name).toBe('Bell');
    await applyGuardedOps(undoRequest(renamed));
    expect(macro.source.name).toBe('Ring the bell');
  });
});
