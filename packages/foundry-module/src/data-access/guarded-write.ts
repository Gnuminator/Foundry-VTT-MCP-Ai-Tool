/**
 * Guarded writes, module side (plan step 0.2).
 *
 * The backend owns plans, confirmation and the audit log (kept in the
 * off-Foundry vault, so previous values never sit in world data that every
 * client receives). This file is the part that must run inside Foundry:
 *
 * - `snapshotGuardedOps` reads the current state of everything a plan touches
 *   (for the diff at plan time, and as the expected state at apply time).
 * - `applyGuardedOps` applies a confirmed plan, or undoes an applied one, after
 *   re-checking every precondition: a GM client, the master "Allow Write
 *   Operations" setting, the feature's own switch (apply only), and that the
 *   documents still look exactly like the expected state (a conflict writes
 *   nothing). Actors and Items it touches get the 2014/2024 rules tag. A failed
 *   op rolls back the ops before it. Success is logged to the GM-only session
 *   feed as a `gm-change` event.
 *
 * Wire types mirror `shared/src/guarded-write.ts`; `GuardedOp` is the shared type (type-only).
 */
import type { GuardedOp } from '@gnuminator/shared';
import type { ChangeWriteMode } from '../change-journal-types.js';
import { MODULE_ID } from '../constants.js';
import { eventTracker } from '../session-events.js';
import {
  WRITES_OFF_MESSAGE,
  featureName,
  featureOffMessage,
  isFeatureEnabled,
  isKnownFeature,
  isReadOnlyFeature,
} from '../guarded-features.js';
import { staleStamp } from './start-stamp.js';
import { assertMacroCreateData } from '@gnuminator/shared/browser';
import { assertMacroUpdateAllowed } from '../macro-forge.js';
import { assertUserCreateAllowed, assertUserDeleteAllowed } from '../table-viewer-user.js';
import { assertUserRoleChange, assertUserUpdate } from '../user-role.js';
import { unsetKeyUpdate } from '../systems/core.js';
import {
  assertSetupFeature,
  MODULE_LIST_TOO_LARGE_MESSAGE,
  clearModuleReload,
  executeVirtualUpdate,
  flushModuleReload,
  isModuleListOp,
  isVirtualUuid,
  moduleClosureProblem,
  moduleListTooLarge,
  noteIncompleteRollback,
  snapshotVirtual,
  virtualSource,
} from './virtual-targets.js';
import {
  RULES_FLAG_PATH,
  rulesTagForCreate,
  rulesTagUpdateIfChanged,
  type RulesVersion,
} from '../systems/dnd5e/rules-version.js';

// ---------------------------------------------------------------------------
// Wire types (mirror of shared/src/guarded-write.ts)
// ---------------------------------------------------------------------------

export const GUARDED_OP_KINDS = ['update', 'create', 'delete'] as const;

/** Set values at dot paths (`changes`) and remove keys (`unset`) on one document. */
export interface GuardedUpdateOp {
  kind: 'update';
  uuid: string;
  changes: Record<string, unknown>;
  unset?: string[];
  /** A damage plan's dnd5e damage type; carried in the write's marker, never written. */
  damageType?: string;
  /** A damage or healing plan op (the apply marks the write so the feed can fold its row). */
  hpLine?: boolean;
}

/** Create a document: top-level (`documentName` only) or embedded (`parentUuid`). */
export interface GuardedCreateOp {
  kind: 'create';
  documentName: string;
  parentUuid?: string;
  data: Record<string, unknown>;
  /** Keep `data._id` (used by undo to restore a deleted document). */
  keepId?: boolean;
}

export interface GuardedDeleteOp {
  kind: 'delete';
  uuid: string;
}

export type { GuardedOp };

/** A value at a path; JSON cannot carry `undefined`, so absence is explicit. */
export interface PathValue {
  path: string;
  present: boolean;
  value?: unknown;
}

/** The state of one op's target. */
export interface OpSnapshot {
  /** update/delete: the target exists. create: the parent exists (always true top-level). */
  exists: boolean;
  documentName?: string;
  name?: string | null;
  /** update: current values of every path the op sets or unsets. */
  values?: PathValue[];
  /** delete: `_stats.modifiedTime`, compared when the expected snapshot has one. */
  modifiedTime?: number | null;
  /**
   * An effect's content without Foundry's own bookkeeping (`_stats`, `duration.expired`).
   * When both sides have one it replaces the `modifiedTime` check: a turn passing is not an edit.
   */
  contentHash?: string;
  /** create with keepId: a document with that id already exists. */
  idTaken?: boolean;
  /**
   * delete of a Scene Level: how many tokens, tiles, walls, lights, sounds, notes, drawings and
   * regions sit on it. Foundry deletes them with the Level, and undo would bring back only the
   * empty Level, so a delete is refused while this is above 0.
   */
  levelContents?: number;
}

export interface GuardedApplyRequest {
  changeId: string;
  feature: string;
  mode: 'apply' | 'undo';
  summary: string;
  ops: GuardedOp[];
  expected: OpSnapshot[];
  /** GM choice for the rules tag when detection cannot tell 2014 from 2024. */
  rulesVersion?: RulesVersion;
}

export interface GuardedOpResult {
  index: number;
  kind: GuardedOp['kind'];
  /** Target uuid (update/delete) or the created document's uuid. */
  uuid: string;
  documentName: string;
  name: string | null;
  parentUuid: string | null;
  /** update: values before and after, including the rules tag path when added. */
  before?: PathValue[];
  after?: PathValue[];
  /** delete: full source data before deletion (for undo). */
  deleted?: Record<string, unknown>;
  /** delete in an undo: the document was already gone, nothing was deleted (no `deleted`). */
  alreadyGone?: true;
  /** create: `_stats.modifiedTime` of the new document (undo conflict check). */
  modifiedTime?: number | null;
  /** create of an ActiveEffect: its content hash (see OpSnapshot.contentHash). */
  contentHash?: string;
}

export interface GuardedApplyResult {
  changeId: string;
  mode: 'apply' | 'undo';
  appliedAt: string;
  results: GuardedOpResult[];
}

/**
 * `guardedApplyOutcome({changeId})` (lane 1, PB-04): what happened to an apply
 * whose reply the backend never got. Local mirror of the shared
 * `GuardedApplyOutcome` / `GUARDED_OUTCOME_MEMORY` (the module does not import
 * the shared package; `guarded-write.contract.test.ts` compares the values).
 */
export const GUARDED_OUTCOME_MEMORY = 50;

export type GuardedApplyOutcome =
  | { changeId: string; status: 'in-progress' }
  | { changeId: string; status: 'applied'; result: GuardedApplyResult }
  | { changeId: string; status: 'failed'; error: string }
  | { changeId: string; status: 'unknown' };

/** Largest plan the module accepts in one apply. */
const MAX_OPS = 200;

/** The last {@link GUARDED_OUTCOME_MEMORY} applies, oldest first (Map keeps insertion order). */
const outcomes = new Map<string, GuardedApplyOutcome>();

function rememberOutcome(outcome: GuardedApplyOutcome): void {
  // Re-inserting moves a repeated changeId (for example an undo) to the newest slot.
  outcomes.delete(outcome.changeId);
  outcomes.set(outcome.changeId, outcome);
  while (outcomes.size > GUARDED_OUTCOME_MEMORY) {
    const oldest = outcomes.keys().next();
    if (oldest.done) break;
    outcomes.delete(oldest.value);
  }
}

/** What this browser knows about an apply (`unknown` after a reload or for a stranger). */
export function guardedApplyOutcome(data: unknown): GuardedApplyOutcome {
  const changeId = (data as { changeId?: unknown } | null | undefined)?.changeId;
  if (typeof changeId !== 'string' || !changeId) {
    throw new Error('Outcome request needs a changeId');
  }
  return outcomes.get(changeId) ?? { changeId, status: 'unknown' };
}

/** Test hook: forget every remembered outcome. */
export function resetGuardedOutcomes(): void {
  outcomes.clear();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** JSON-stable stringify (sorted keys), for equality of plain data. */
function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function sameValue(a: PathValue | undefined, b: PathValue | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.present !== b.present) return false;
  return !a.present || stableStringify(a.value) === stableStringify(b.value);
}

/** The document's stored (source) data. */
function sourceOf(doc: FoundryDocument): Record<string, unknown> {
  return doc.toObject(true);
}

function readPath(source: Record<string, unknown>, path: string): PathValue {
  let node: unknown = source;
  for (const key of path.split('.')) {
    if (node === null || typeof node !== 'object' || !(key in node)) {
      return { path, present: false };
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node === undefined ? { path, present: false } : { path, present: true, value: node };
}

function modifiedTimeOf(source: Record<string, unknown>): number | null {
  const stats = source._stats as { modifiedTime?: unknown } | undefined;
  return typeof stats?.modifiedTime === 'number' ? stats.modifiedTime : null;
}

/**
 * A fingerprint (FNV-1a of the stable JSON) of an ActiveEffect without what Foundry rewrites by
 * itself as turns pass (its `_stats` and the `duration.expired` flag; `start` stays in, a later
 * revive stamps a new one), so Undo of a timed condition still
 * works after a turn, while a real edit (name, statuses, changes, duration value) still conflicts.
 * Other document types have none.
 */
function contentHashOf(doc: FoundryDocument | null | undefined): string | undefined {
  if (doc?.documentName !== 'ActiveEffect') return undefined;
  const { _stats, ...rest } = sourceOf(doc);
  void _stats;
  const duration = rest.duration;
  if (duration && typeof duration === 'object') {
    const { expired, ...kept } = duration as Record<string, unknown>;
    void expired;
    rest.duration = kept;
  }
  const text = stableStringify(rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
}

function hashField(doc: FoundryDocument): { contentHash?: string } {
  const contentHash = contentHashOf(doc);
  return contentHash === undefined ? {} : { contentHash };
}

function nameOf(doc: FoundryDocument): string | null {
  const name = (doc as { name?: unknown }).name;
  if (typeof name === 'string') return name;
  // A map note carries its label in `text`, so the diff and Recent Changes can name it.
  const text = doc.documentName === 'Note' ? (doc as { text?: unknown }).text : undefined;
  return typeof text === 'string' && text ? text : null;
}

/** The parent document of an embedded one, for diff labels; undefined when there is none. */
function parentOf(
  doc: FoundryDocument | null
): { documentName: string; name: string | null } | undefined {
  if (!doc) return undefined;
  const documentName = (doc as { documentName?: unknown }).documentName;
  if (typeof documentName !== 'string') return undefined;
  return { documentName, name: nameOf(doc) };
}

function updatePaths(op: GuardedUpdateOp): string[] {
  return [...Object.keys(op.changes), ...(op.unset ?? [])];
}

function documentClassFor(documentName: string): FoundryDocumentClass<FoundryDocument> {
  const fromConfig = (CONFIG[documentName] as { documentClass?: unknown } | undefined)
    ?.documentClass;
  const cls = fromConfig ?? (globalThis as Record<string, unknown>)[documentName];
  if (!cls || typeof (cls as { create?: unknown }).create !== 'function') {
    throw new Error(`Unknown document type: ${documentName}`);
  }
  return cls as FoundryDocumentClass<FoundryDocument>;
}

function isRulesTagged(documentName: string): boolean {
  return documentName === 'Actor' || documentName === 'Item';
}

async function resolve(uuid: string): Promise<FoundryDocument | null> {
  if (typeof uuid !== 'string' || !uuid) return null;
  return fromUuid(uuid);
}

/** Existing embedded/top-level document with a given id, for keepId creates. */
async function findExistingForCreate(op: GuardedCreateOp): Promise<boolean> {
  const id = op.data._id;
  if (!op.keepId || typeof id !== 'string') return false;
  const uuid = op.parentUuid
    ? `${op.parentUuid}.${op.documentName}.${id}`
    : `${op.documentName}.${id}`;
  return (await resolve(uuid)) !== null;
}

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

/** The label of a document about to be created (a map note's is its `text`). */
function createName(op: GuardedCreateOp): string | null {
  const label = op.documentName === 'Note' ? (op.data.text ?? op.data.name) : op.data.name;
  return typeof label === 'string' ? label : null;
}

const LEVEL_COLLECTIONS = [
  'tokens',
  'tiles',
  'walls',
  'lights',
  'sounds',
  'notes',
  'drawings',
  'regions',
] as const;

/** Things in the parent scene that name this Level (`level` or `levels`); 0 when unknown. */
function countOnLevel(level: FoundryDocument): number {
  const id = (level as { id?: unknown }).id;
  const scene = (level as { parent?: unknown }).parent as Record<string, unknown> | null;
  if (typeof id !== 'string' || !scene) return 0;
  let count = 0;
  for (const key of LEVEL_COLLECTIONS) {
    const collection = scene[key] as { contents?: unknown } | undefined;
    const docs = Array.isArray(collection?.contents) ? (collection.contents as unknown[]) : [];
    for (const d of docs) {
      const src = (d as { _source?: Record<string, unknown> })._source ?? {};
      const levels = src.levels;
      if (src.level === id || (Array.isArray(levels) && levels.includes(id))) count++;
    }
  }
  return count;
}

async function snapshotOp(op: GuardedOp): Promise<OpSnapshot> {
  switch (op.kind) {
    case 'update': {
      if (isVirtualUuid(op.uuid)) {
        const paths = updatePaths(op);
        const virtual = snapshotVirtual(op.uuid, paths, op.changes);
        if (!virtual.exists) return { exists: false };
        return {
          exists: true,
          documentName: virtual.documentName,
          name: virtual.name,
          values: paths.map(path => readPath(virtual.source, path)),
        };
      }
      const doc = await resolve(op.uuid);
      if (!doc) return { exists: false };
      if (doc.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
      // A role plan is checked before the GM sees it (the feature is checked again at apply).
      if (doc.documentName === 'User') {
        assertUserRoleChange(doc, {
          ...op.changes,
        });
      }
      const source = sourceOf(doc);
      return {
        exists: true,
        documentName: doc.documentName,
        name: nameOf(doc),
        values: updatePaths(op).map(path => readPath(source, path)),
      };
    }
    case 'delete': {
      const doc = await resolve(op.uuid);
      if (!doc) return { exists: false };
      if (doc.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
      const parent = parentOf((doc as { parent?: FoundryDocument | null }).parent ?? null);
      const levelContents = doc.documentName === 'Level' ? countOnLevel(doc) : undefined;
      return {
        exists: true,
        documentName: doc.documentName,
        name: nameOf(doc),
        modifiedTime: modifiedTimeOf(sourceOf(doc)),
        ...hashField(doc),
        ...(parent ? { parent } : {}),
        ...(levelContents === undefined ? {} : { levelContents }),
      };
    }
    case 'create': {
      if (op.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
      const parent = op.parentUuid ? await resolve(op.parentUuid) : null;
      const parentLabel = parentOf(parent);
      return {
        exists: op.parentUuid ? parent !== null : true,
        documentName: op.documentName,
        name: createName(op),
        idTaken: await findExistingForCreate(op),
        ...(parentLabel ? { parent: parentLabel } : {}),
      };
    }
  }
}

function validateOps(ops: unknown): GuardedOp[] {
  if (!Array.isArray(ops) || ops.length === 0) throw new Error('A plan needs at least one op');
  if (ops.length > MAX_OPS) throw new Error(`A plan may hold at most ${MAX_OPS} ops`);
  for (const op of ops as GuardedOp[]) {
    if (!op || !(GUARDED_OP_KINDS as readonly string[]).includes(op.kind)) {
      throw new Error('Unknown op kind');
    }
    if (op.kind === 'update') {
      if (typeof op.uuid !== 'string' || !op.changes || typeof op.changes !== 'object') {
        throw new Error('An update op needs uuid and changes');
      }
      if (updatePaths(op).some(p => !p || p.startsWith('_id') || p.includes('-='))) {
        throw new Error('An update op cannot touch _id or use -= keys (use unset)');
      }
    } else if (op.kind === 'delete') {
      if (typeof op.uuid !== 'string') throw new Error('A delete op needs uuid');
    } else if (typeof op.documentName !== 'string' || !op.data || typeof op.data !== 'object') {
      throw new Error('A create op needs documentName and data');
    }
  }
  return ops as GuardedOp[];
}

/** Current state of every op's target (plan-time diff, apply-time expectations). */
export async function snapshotGuardedOps(ops: unknown): Promise<OpSnapshot[]> {
  const valid = validateOps(ops);
  const snapshots: OpSnapshot[] = [];
  for (const op of valid) snapshots.push(await snapshotOp(op));
  return snapshots;
}

// ---------------------------------------------------------------------------
// Apply / undo
// ---------------------------------------------------------------------------

/** Why `current` does not match `expected`, or null when it does. */
function conflictReason(
  op: GuardedOp,
  expected: OpSnapshot,
  current: OpSnapshot,
  mode: GuardedApplyRequest['mode']
): string | null {
  // An undo or redo that deletes a document someone else already removed (a spawned token the
  // GM killed in play, an effect dnd5e ended) is as wanted: `executeDelete` reports it as
  // `alreadyGone` and the rest of the change still goes through.
  if (mode === 'undo' && op.kind === 'delete' && !current.exists) return null;
  if (op.kind === 'create') {
    if (!current.exists) return 'the parent document no longer exists';
    if (current.idTaken) return 'a document with that id already exists';
    return null;
  }
  if (expected.exists !== current.exists) {
    return current.exists ? 'the document exists again' : 'the document no longer exists';
  }
  if (op.kind === 'delete') {
    if ((current.levelContents ?? 0) > 0) {
      return `${current.levelContents} thing(s) sit on this level and Foundry would delete them with it`;
    }
    if (expected.contentHash !== undefined && current.contentHash !== undefined) {
      return expected.contentHash === current.contentHash
        ? null
        : 'the document was modified since';
    }
    if (
      expected.modifiedTime !== undefined &&
      expected.modifiedTime !== null &&
      expected.modifiedTime !== current.modifiedTime
    ) {
      return 'the document was modified since';
    }
    return null;
  }
  for (const path of updatePaths(op)) {
    const want = expected.values?.find(v => v.path === path);
    const have = current.values?.find(v => v.path === path);
    if (!sameValue(want, have)) return `"${path}" changed since`;
  }
  return null;
}

function requireWriteAccess(req: GuardedApplyRequest): void {
  if (!game.user?.isGM) throw new Error('Guarded writes run on a GM client only');
  let writesAllowed: boolean;
  try {
    writesAllowed = game.settings.get(MODULE_ID, 'allowWriteOperations') === true;
  } catch {
    writesAllowed = false;
  }
  if (!writesAllowed) throw new Error(WRITES_OFF_MESSAGE);
  // Foundry refuses sound changes until the browser has unlocked audio (a click); a reload locks
  // it again, so an apply or undo of music would fail half way.
  const audio = (game as unknown as { audio?: { locked?: boolean } }).audio;
  if (
    audio?.locked &&
    req.ops.some(
      op => 'uuid' in op && typeof op.uuid === 'string' && op.uuid.startsWith('Playlist.')
    )
  ) {
    throw new Error(
      'Foundry has not unlocked audio in the GM browser yet. Click anywhere in the Foundry window once, then try again.'
    );
  }
  if (req.mode === 'apply') {
    if (!isKnownFeature(req.feature)) {
      throw new Error(`Unknown feature "${req.feature}" (not installed in this module version)`);
    }
    if (isReadOnlyFeature(req.feature)) {
      throw new Error(`The "${req.feature}" feature is read-only and takes no plans`);
    }
    if (!isFeatureEnabled(req.feature)) {
      throw new Error(featureOffMessage(featureName(req.feature)));
    }
  }
}

interface Executed {
  op: GuardedOp;
  result: GuardedOpResult;
}

/**
 * The marker every write of the executor carries in its operation options, so
 * the change journal (I-109) can say which AI change made it. A rollback
 * carries the original apply's changeId with mode `rollback`. A new object per write (pre-hooks add to it).
 */
function writeMarker(
  req: GuardedApplyRequest,
  changeMode: ChangeWriteMode = req.mode
): Record<string, unknown> {
  const restore = req.feature === 'change-undo' ? { restore: true } : {};
  return { [MODULE_ID]: { changeId: req.changeId, changeMode, ...restore } };
}

/** The token fields Foundry 14 treats as movement (`TokenDocument.MOVEMENT_FIELDS`). */
const TOKEN_MOVEMENT_FIELDS = ['x', 'y', 'elevation', 'width', 'height', 'depth', 'shape', 'level'];

/**
 * The options of one update write: the marker, plus, for a token's position or size, a placement.
 * Foundry 14 treats such an update as a straight move that stops at the first wall or blocking
 * token ("Foundry did not keep x, y") and fires every region behaviour along the line (a trap, a
 * teleport, a pause) that undo cannot take back. A planned move was checked when it was planned
 * (the NPC turn assistant paths round walls and creatures) and the GM confirmed it, and its undo
 * must be able to go back, so the token is placed: one `displace` waypoint (a teleport: walls and
 * cost do not apply, nothing is entered along the way). Region behaviours that react to a plain
 * enter or exit still see the destination; Teleport Token and Change Level ignore a displace move.
 */
function writeOptions(
  doc: FoundryDocument,
  update: Record<string, unknown>,
  req: GuardedApplyRequest,
  changeMode?: ChangeWriteMode
): Record<string, unknown> {
  const options = writeMarker(req, changeMode);
  if (doc.documentName === 'Token' && doc.id && TOKEN_MOVEMENT_FIELDS.some(f => f in update)) {
    const waypoint: Record<string, unknown> = { action: 'displace' };
    for (const field of TOKEN_MOVEMENT_FIELDS) {
      if (field in update) waypoint[field] = update[field];
    }
    options.movement = {
      [doc.id]: {
        waypoints: [waypoint],
        constrainOptions: { ignoreWalls: true, ignoreCost: true, ignoreTokens: true },
      },
    };
  }
  return options;
}

async function executeUpdate(
  op: GuardedUpdateOp,
  index: number,
  req: GuardedApplyRequest,
  changeMode?: ChangeWriteMode
): Promise<GuardedOpResult> {
  if (isVirtualUuid(op.uuid)) return executeVirtual(op, index, req);
  const doc = await resolve(op.uuid);
  if (!doc) throw new Error(`Document not found: ${op.uuid}`);
  if (doc.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
  if (doc.documentName === 'User') {
    assertUserUpdate(
      doc,
      Object.keys(op.changes ?? {}),
      op.unset ?? [],
      op.changes ?? {},
      req.feature
    );
  }
  if (doc.documentName === 'Macro') {
    assertMacroUpdateAllowed(req.feature, [...Object.keys(op.changes ?? {}), ...(op.unset ?? [])]);
  }
  const changes: Record<string, unknown> = { ...op.changes };
  if (req.mode === 'apply' && isRulesTagged(doc.documentName) && !(RULES_FLAG_PATH in changes)) {
    Object.assign(changes, rulesTagUpdateIfChanged(doc as Actor | Item, req.rulesVersion));
  }
  const unset = op.unset ?? [];
  const paths = [...Object.keys(changes), ...unset];
  const beforeSource = sourceOf(doc);
  const before = paths.map(path => readPath(beforeSource, path));
  const ownershipKeys = unset.map(ownershipKeyOf).filter((key): key is string => key !== null);
  const update: Record<string, unknown> = { ...changes };
  for (const path of unset) {
    if (ownershipKeyOf(path) === null) Object.assign(update, unsetKeyUpdate(path));
  }
  if (Object.keys(update).length > 0) {
    const options = writeOptions(doc, update, req, changeMode);
    // Only a damage apply: an undo restores HP and is no damage.
    if (op.damageType && req.mode === 'apply') {
      (options[MODULE_ID] as Record<string, unknown>).damageType = op.damageType;
    }
    if (op.hpLine && req.mode === 'apply') {
      (options[MODULE_ID] as Record<string, unknown>).hpLine = true;
    }
    await doc.update(update, options);
  }
  await removeOwnershipKeys(doc, ownershipKeys, writeMarker(req, changeMode));
  const afterSource = sourceOf(doc);
  const result: GuardedOpResult = {
    index,
    kind: 'update',
    uuid: doc.uuid,
    documentName: doc.documentName,
    name: nameOf(doc),
    parentUuid: doc.parent?.uuid ?? null,
    before,
    after: paths.map(path => readPath(afterSource, path)),
  };
  const dropped = droppedPaths(doc.documentName, changes, afterSource);
  if (dropped.length > 0) {
    // This op is not in the caller's rollback list yet: put back what did land. Not during a
    // rollback, where "before" is the state the rollback is undoing.
    let restored = 'the change was undone';
    if ((changeMode ?? req.mode) === 'rollback') {
      restored = 'it was not written again';
    } else {
      try {
        const undoOp = inverseOf(result);
        if (undoOp.kind === 'update') {
          const restore: Record<string, unknown> = { ...undoOp.changes };
          for (const path of undoOp.unset ?? []) Object.assign(restore, unsetKeyUpdate(path));
          await doc.update(restore, writeOptions(doc, restore, req, 'rollback'));
        }
      } catch {
        restored = 'putting the earlier values back failed too: check the token by hand';
      }
    }
    throw new Error(
      `Foundry did not keep ${dropped.map(path => `"${path}"`).join(', ')} (a constrained move, a hook or a region refused it); ${restored}`
    );
  }
  return result;
}

const SETTING_DOCUMENT_REFUSAL =
  'Settings are changed through GameSetting.<namespace>.<key>, not as documents';

/** An update of a setting or a pack's configuration (virtual-targets.ts). */
async function executeVirtual(
  op: GuardedUpdateOp,
  index: number,
  req: GuardedApplyRequest
): Promise<GuardedOpResult> {
  assertSetupFeature(req.feature);
  const unset = op.unset ?? [];
  const paths = [...Object.keys(op.changes ?? {}), ...unset];
  const target = snapshotVirtual(op.uuid, paths, op.changes);
  if (!target.exists) {
    if (isModuleListOp(op.uuid) && moduleListTooLarge()) {
      throw new Error(MODULE_LIST_TOO_LARGE_MESSAGE);
    }
    throw new Error(`Target not found: ${op.uuid}`);
  }
  const before = paths.map(path => readPath(target.source, path));
  await executeVirtualUpdate(op.uuid, { ...op.changes }, unset, req.changeId);
  const after = virtualSource(op.uuid);
  return {
    index,
    kind: 'update',
    uuid: op.uuid,
    documentName: target.documentName,
    name: target.name,
    parentUuid: null,
    before,
    after: paths.map(path => readPath(after, path)),
  };
}

/** Token geometry: the paths Foundry 14 can drop without an error. */
const VERIFIED_TOKEN_PATHS = new Set(['x', 'y', 'width', 'height', 'depth']);

/**
 * Token position and size paths that Foundry did not store as asked. Foundry 14 drops these
 * silently when a constrained move, a `preMoveToken` hook or a region says no. Nothing else is
 * compared: Foundry normalises many other values on the way in (rotation wraps, empty colours
 * become null, text is trimmed, numbers are rounded or clamped).
 */
function droppedPaths(
  documentName: string,
  changes: Record<string, unknown>,
  afterSource: Record<string, unknown>
): string[] {
  if (documentName !== 'Token') return [];
  const dropped: string[] = [];
  for (const [path, asked] of Object.entries(changes)) {
    if (!VERIFIED_TOKEN_PATHS.has(path) || typeof asked !== 'number') continue;
    const have = readPath(afterSource, path);
    if (!have.present || have.value !== asked) dropped.push(path);
  }
  return dropped;
}

/** The user key of a single-key `ownership.<key>` path, or null for any other path. */
function ownershipKeyOf(path: string): string | null {
  return /^ownership\.([^.]+)$/.exec(path)?.[1] ?? null;
}

/**
 * Foundry 14 rejects a deletion of one `ownership.<userId>` key (neither the
 * ForcedDeletion marker nor `-=`; seen live, F5 L3): it logs "ownership: is
 * not a mapping of user IDs and document permission levels" and keeps the
 * entry, so undoing "give Player OBSERVER" left it. Such keys are never sent
 * as deletions; when one is present, replace the whole ownership map without
 * it, the way Foundry's own ownership dialog does (`recursive: false`). Only
 * the top-level `ownership` field, so nothing else can be replaced by accident.
 */
async function removeOwnershipKeys(
  doc: FoundryDocument,
  keys: string[],
  marker: Record<string, unknown>
): Promise<void> {
  if (keys.length === 0) return;
  const current = (sourceOf(doc) as { ownership?: Record<string, unknown> }).ownership;
  if (!current || !keys.some(key => key in current)) return;
  const ownership = { ...current };
  for (const key of keys) delete ownership[key];
  await doc.update({ ownership }, { diff: false, recursive: false, ...marker });
}

async function executeCreate(
  op: GuardedCreateOp,
  index: number,
  req: GuardedApplyRequest,
  changeMode?: ChangeWriteMode
): Promise<GuardedOpResult> {
  if (op.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
  if (op.documentName === 'User') assertUserCreateAllowed(req.feature, op.data);
  if (op.documentName === 'Macro') assertMacroCreateData(req.feature, op.data, req.mode);
  const data = foundry.utils.deepClone(op.data);
  if (req.mode === 'apply' && isRulesTagged(op.documentName)) {
    const tag = rulesTagForCreate(data, req.rulesVersion);
    if (tag) {
      const flags = (data.flags ??= {}) as Record<string, Record<string, unknown>>;
      flags[MODULE_ID] = { ...(flags[MODULE_ID] ?? {}), rules: tag };
    }
  }
  const operation = { ...(op.keepId ? { keepId: true } : {}), ...writeMarker(req, changeMode) };
  let created: FoundryDocument | undefined;
  if (op.parentUuid) {
    const parent = await resolve(op.parentUuid);
    if (!parent) throw new Error(`Parent not found: ${op.parentUuid}`);
    const docs = await parent.createEmbeddedDocuments(op.documentName, [data], operation);
    created = docs[0];
  } else {
    created = await documentClassFor(op.documentName).create(data, operation);
  }
  if (!created) throw new Error(`Foundry did not create the ${op.documentName}`);
  return {
    index,
    kind: 'create',
    uuid: created.uuid,
    documentName: op.documentName,
    name: nameOf(created),
    parentUuid: op.parentUuid ?? null,
    modifiedTime: modifiedTimeOf(sourceOf(created)),
    ...hashField(created),
  };
}

async function executeDelete(
  op: GuardedDeleteOp,
  index: number,
  req: GuardedApplyRequest,
  changeMode?: ChangeWriteMode
): Promise<GuardedOpResult> {
  const doc = await resolve(op.uuid);
  if (!doc) {
    // In an undo or redo a document that is already gone is as wanted: dnd5e deletes an
    // effect's dependents by itself in the active GM's browser when the effect goes.
    if (req.mode === 'undo') return goneResult(op, index);
    throw new Error(`Document not found: ${op.uuid}`);
  }
  if (doc.documentName === 'Setting') throw new Error(SETTING_DOCUMENT_REFUSAL);
  if (doc.documentName === 'User') assertUserDeleteAllowed(req.feature, doc);
  const deleted = sourceOf(doc);
  const result: GuardedOpResult = {
    index,
    kind: 'delete',
    uuid: doc.uuid,
    documentName: doc.documentName,
    name: nameOf(doc),
    parentUuid: doc.parent?.uuid ?? null,
    deleted,
  };
  try {
    await doc.delete(writeMarker(req, changeMode));
  } catch (error) {
    // Gone between the lookup and the delete (dnd5e again): its data was read in time.
    if (req.mode === 'undo' && !(await resolve(op.uuid))) return result;
    throw error;
  }
  return result;
}

/** The result of a delete whose document was already gone (undo and redo only). */
function goneResult(op: GuardedDeleteOp, index: number): GuardedOpResult {
  const parts = op.uuid.split('.');
  return {
    index,
    kind: 'delete',
    uuid: op.uuid,
    documentName: parts.length >= 2 ? parts[parts.length - 2] : 'Document',
    name: null,
    parentUuid: parts.length >= 4 ? parts.slice(0, -2).join('.') : null,
    alreadyGone: true,
  };
}

/** The uuids a document's dnd5e data names as its dependents (`flags.dnd5e.dependents`). */
function dependentUuidsOf(doc: FoundryDocument): string[] {
  const flags = sourceOf(doc).flags as { dnd5e?: { dependents?: unknown } } | undefined;
  const list = flags?.dnd5e?.dependents;
  if (!Array.isArray(list)) return [];
  return list
    .map(d => (d as { uuid?: unknown } | null)?.uuid)
    .filter((u): u is string => typeof u === 'string');
}

/**
 * The order to run the ops in: as planned, except that a delete goes before the delete of
 * the document whose dnd5e dependents name it. dnd5e deletes an effect's dependents (the
 * effects, templates and summons of an ended concentration) by itself when the effect goes;
 * a plan that deletes both (the undo of what re-created them, a redo) would otherwise find
 * the dependent gone. The deletes keep the positions the plan gave them.
 */
async function executionOrder(ops: GuardedOp[]): Promise<number[]> {
  const order = ops.map((_, i) => i);
  const deletes = ops.flatMap((op, i) => (op.kind === 'delete' ? [{ op, i }] : []));
  if (deletes.length < 2) return order;
  const indexOf = new Map(deletes.map(d => [d.op.uuid, d.i]));
  const first = new Map<number, number[]>();
  for (const { op, i } of deletes) {
    const doc = await resolve(op.uuid);
    const named = doc ? dependentUuidsOf(doc) : [];
    first.set(
      i,
      named.map(u => indexOf.get(u)).filter((j): j is number => j !== undefined && j !== i)
    );
  }
  const sorted: number[] = [];
  const seen = new Set<number>();
  const visit = (i: number): void => {
    if (seen.has(i)) return;
    seen.add(i);
    for (const j of first.get(i) ?? []) visit(j);
    sorted.push(i);
  };
  for (const { i } of deletes) visit(i);
  deletes.forEach(({ i }, k) => {
    order[i] = sorted[k];
  });
  return order;
}

/**
 * The op that reverses an executed op (used for rollback here and undo in the backend). A
 * delete marked `alreadyGone` removed nothing and has no inverse; the rollback skips it.
 */
export function inverseOf(executed: GuardedOpResult): GuardedOp {
  if (executed.kind === 'delete' && executed.alreadyGone) {
    throw new Error(`${executed.uuid} was already gone when it was deleted; nothing to reverse`);
  }
  switch (executed.kind) {
    case 'update': {
      const changes: Record<string, unknown> = {};
      const unset: string[] = [];
      for (const value of executed.before ?? []) {
        if (value.present) changes[value.path] = value.value;
        else unset.push(value.path);
      }
      return { kind: 'update', uuid: executed.uuid, changes, unset };
    }
    case 'create':
      return { kind: 'delete', uuid: executed.uuid };
    case 'delete': {
      const op: GuardedCreateOp = {
        kind: 'create',
        documentName: executed.documentName,
        data: executed.deleted ?? {},
        keepId: true,
      };
      if (executed.parentUuid) op.parentUuid = executed.parentUuid;
      return op;
    }
  }
}

async function rollback(done: Executed[], original: GuardedApplyRequest): Promise<string[]> {
  const failures: string[] = [];
  const undoReq: GuardedApplyRequest = {
    changeId: original.changeId,
    feature: 'rollback',
    mode: 'undo',
    summary: 'rollback',
    ops: [],
    expected: [],
  };
  for (const { result } of [...done].reverse()) {
    if (result.alreadyGone) continue;
    try {
      await executeOp(inverseOf(result), result.index, undoReq, 'rollback');
    } catch (error) {
      failures.push(
        `op ${result.index}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return failures;
}

function executeOp(
  op: GuardedOp,
  index: number,
  req: GuardedApplyRequest,
  changeMode?: ChangeWriteMode
): Promise<GuardedOpResult> {
  switch (op.kind) {
    case 'update':
      return executeUpdate(op, index, req, changeMode);
    case 'create':
      return executeCreate(op, index, req, changeMode);
    case 'delete':
      return executeDelete(op, index, req, changeMode);
  }
}

/**
 * Apply (or undo) a confirmed plan. Throws before writing anything when a
 * precondition fails or the documents changed since the plan was made.
 */
export async function applyGuardedOps(request: unknown): Promise<GuardedApplyResult> {
  const req = request as GuardedApplyRequest;
  if (!req || typeof req.changeId !== 'string' || !req.changeId) {
    throw new Error('Apply request needs a changeId');
  }
  if (req.mode !== 'apply' && req.mode !== 'undo') throw new Error('mode must be apply or undo');
  if (typeof req.feature !== 'string') throw new Error('Apply request needs a feature');
  const ops = validateOps(req.ops);
  if (!Array.isArray(req.expected) || req.expected.length !== ops.length) {
    throw new Error('Apply request needs one expected snapshot per op');
  }
  requireWriteAccess(req);

  rememberOutcome({ changeId: req.changeId, status: 'in-progress' });
  try {
    const result = await runGuardedApply(req, ops);
    rememberOutcome({ changeId: req.changeId, status: 'applied', result });
    flushModuleReload(req.changeId);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    rememberOutcome({ changeId: req.changeId, status: 'failed', error: message });
    clearModuleReload(req.changeId);
    throw error;
  }
}

async function runGuardedApply(
  req: GuardedApplyRequest,
  ops: GuardedOp[]
): Promise<GuardedApplyResult> {
  // Conflict check: every target must still look like the expected state.
  const current = await snapshotGuardedOps(ops);
  const conflicts: string[] = [];
  ops.forEach((op, i) => {
    // A module list that grew past what a plan can read back snapshots as missing: say so.
    const tooLarge =
      op.kind === 'update' &&
      isModuleListOp(op.uuid) &&
      current[i]?.exists === false &&
      moduleListTooLarge();
    const reason = tooLarge
      ? MODULE_LIST_TOO_LARGE_MESSAGE
      : (conflictReason(op, req.expected[i], current[i], req.mode) ??
        staleStamp(op, req.mode, req.feature));
    if (reason) conflicts.push(`op ${i} (${op.kind}): ${reason}`);
    // The modules a flag drags along are worked out again here: the world may have changed.
    if (req.mode === 'apply' && op.kind === 'update') {
      const problem = moduleClosureProblem(op.uuid, op.changes ?? {}, op.unset ?? []);
      if (problem) {
        conflicts.push(
          `op ${i} (update): the modules involved changed since the plan was made (${problem}); plan it again`
        );
      }
    }
  });
  if (conflicts.length > 0) {
    throw new Error(`Conflict, nothing was written: ${conflicts.join('; ')}`);
  }

  const done: Executed[] = [];
  for (const index of await executionOrder(ops)) {
    const op = ops[index];
    try {
      done.push({ op, result: await executeOp(op, index, req) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failures = await rollback(done, req);
      const reloads = failures.length > 0 && noteIncompleteRollback(req.changeId);
      const rolled =
        failures.length === 0
          ? `the ${done.length} earlier op(s) were rolled back`
          : `rollback incomplete: ${failures.join('; ')}${reloads ? ' (the module list may have changed, so the windows reload to match)' : ''}`;
      throw new Error(`Op ${index} (${op.kind}) failed: ${message}; ${rolled}`, {
        cause: error,
      });
    }
  }

  const appliedAt = new Date().toISOString();
  eventTracker.logSessionEvent('gm-change', gmChangeText(req.mode, req.summary), {
    details: {
      changeId: req.changeId,
      feature: req.feature,
      mode: req.mode,
      ops: ops.length,
      documents: done.map(d => d.result.uuid),
    },
  });
  // In plan order (the deletes may have run in another order).
  const results = done.map(d => d.result).sort((a, b) => a.index - b.index);
  return { changeId: req.changeId, mode: req.mode, appliedAt, results };
}

/**
 * Feed text for a change. The backend names an undo "Undo: <summary>", so an
 * undo reads "Undid: <summary>", not "Undid: Undo: <summary>".
 */
function gmChangeText(mode: unknown, summary: unknown): string {
  const text = typeof summary === 'string' ? summary : '';
  if (mode === 'undo') return `Undid: ${text.replace(/^Undo:\s*/, '')}`.trim();
  return `Applied: ${text}`.trim();
}

/**
 * Put a GM-only `gm-change` event in the session feed for a change the backend
 * applied itself (vault-only plans), so the dashboard feed shows it too.
 */
export function logGmChange(data: unknown): { logged: true } {
  const d = (data ?? {}) as {
    changeId?: unknown;
    feature?: unknown;
    summary?: unknown;
    mode?: unknown;
  };
  if (typeof d.changeId !== 'string' || typeof d.feature !== 'string') {
    throw new Error('logGmChange needs changeId and feature');
  }
  eventTracker.logSessionEvent('gm-change', gmChangeText(d.mode, d.summary), {
    details: { changeId: d.changeId, feature: d.feature, mode: d.mode ?? 'apply', vault: true },
  });
  return { logged: true };
}
