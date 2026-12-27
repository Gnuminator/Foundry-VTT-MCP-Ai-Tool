/**
 * A player character's summon (Eldritch Cannon, Steel Defender and the like) is run by its owner,
 * with no GM click:
 *
 * - It joins the fight with its owner and shares the owner's turn: it sorts right under the owner
 *   in the tracker and "next turn" passes over it.
 * - Its owner may move it on the owner's turn, through Not Your Turn's out-of-turn block.
 * - Its owner can dismiss it from the token HUD (players may not delete tokens).
 * - It leaves the tracker when its token is deleted, when it drops to 0 hit points, or when its
 *   owner leaves the fight.
 *
 * A summon is a token whose actor has `flags.dnd5e.summon.origin` pointing at an item of a player
 * character, which dnd5e's Summon activity writes. The GM's own summons are left alone.
 *
 * Creating and removing combatants and deleting a token is done by the active GM's client. The
 * turn passing and the move exception run on every client, since players end their own turns and
 * drag their own tokens.
 */
import { MODULE_ID } from './constants.js';

/** `flags.<module id>.summonOf`: the id of the owner's combatant in the same fight. */
export const SUMMON_OF_FLAG = 'summonOf';

/** Socket message type: a player asks the GM to delete their summon's token. */
export const DISMISS_SOCKET_TYPE = 'dismissSummon';

interface ActorLike {
  id: string | null;
  uuid: string;
  name: string;
  type?: string;
  flags?: { dnd5e?: { summon?: { origin?: string } } };
  system?: { attributes?: { hp?: { value?: number | null; max?: number | null } } };
  testUserPermission?(user: unknown, level: string): boolean;
}

interface TokenLike {
  id: string;
  name: string;
  hidden?: boolean;
  actor?: ActorLike | null;
  parent?: { id: string; tokens?: Iterable<TokenLike> } | null;
  isOwner?: boolean;
  flags?: Record<string, Record<string, unknown> | undefined>;
  update?(data: Record<string, unknown>): Promise<unknown>;
  delete?(): Promise<unknown>;
}

interface CombatantLike {
  id: string;
  name: string;
  initiative: number | null;
  tokenId: string | null;
  sceneId: string | null;
  actor?: ActorLike | null;
  token?: TokenLike | null;
  isDefeated?: boolean;
  flags?: Record<string, Record<string, unknown> | undefined>;
  parent?: CombatLike | null;
  update(data: Record<string, unknown>): Promise<unknown>;
  recoverCombatUses?(periods: string[]): Promise<unknown>;
}

interface CombatLike {
  id: string;
  scene?: { id: string } | null;
  started?: boolean;
  round: number;
  turn: number | null;
  turns: CombatantLike[];
  combatant?: CombatantLike | null;
  combatants: Iterable<CombatantLike> & { get(id: string): CombatantLike | undefined };
  settings?: { skipDefeated?: boolean };
  getTimeDelta?(r1: number, t1: number | null, r2: number, t2: number | null): number;
  createEmbeddedDocuments(type: string, data: unknown[]): Promise<unknown>;
  deleteEmbeddedDocuments(type: string, ids: string[]): Promise<unknown>;
  setupTurns?(): unknown;
}

/** The parts of `game` this file reads. */
interface GameLike {
  user?: { isGM?: boolean; isActiveGM?: boolean } | null;
  users?: { activeGM?: unknown; get(id: string): unknown };
  combat?: CombatLike | null;
  combats?: Iterable<CombatLike>;
  scenes?: Iterable<SceneLike> & { get(id: string | undefined): SceneLike | undefined };
  socket?: {
    emit(channel: string, data: unknown): void;
    on(channel: string, fn: (data: unknown, senderId?: unknown) => void): void;
  } | null;
}

interface SceneLike {
  id: string;
  tokens: Iterable<TokenLike> & { get(id: string | undefined): TokenLike | undefined };
}

const g = (): GameLike => game as unknown as GameLike;

/** The item a uuid names, or null when it is gone or cannot be read from here. */
function itemByUuid(uuid: string): { actor?: ActorLike | null } | null {
  const { fromUuidSync: resolve } = globalThis as {
    fromUuidSync?: (uuid: string) => { actor?: ActorLike | null } | null;
  };
  try {
    return resolve?.(uuid) ?? null;
  } catch {
    return null;
  }
}

/** The player character who summoned this actor, or null when it is not a player's summon. */
export function summonerOf(actor: ActorLike | null | undefined): ActorLike | null {
  const origin = actor?.flags?.dnd5e?.summon?.origin;
  const owner = origin ? (itemByUuid(origin)?.actor ?? null) : null;
  return owner?.type === 'character' ? owner : null;
}

function sameActor(a: ActorLike | null | undefined, b: ActorLike | null | undefined): boolean {
  return !!a && !!b && a.uuid === b.uuid;
}

function summonFlag(combatant: CombatantLike | null | undefined): string | null {
  const id = combatant?.flags?.[MODULE_ID]?.[SUMMON_OF_FLAG];
  return typeof id === 'string' && id ? id : null;
}

/** The owner's combatant a summon hangs under, or null for anything that is not one. */
function anchorOf(
  combatant: CombatantLike,
  combat: CombatLike | null | undefined
): CombatantLike | null {
  const id = summonFlag(combatant);
  return id ? (combat?.combatants.get(id) ?? null) : null;
}

/** Whether a combatant has no turn of its own: a summon whose owner is in the fight. */
export function sharesTurn(combatant: CombatantLike | null | undefined): boolean {
  if (!combatant) return false;
  return !!anchorOf(combatant, combatant.parent);
}

/** The combatant whose turn this one acts on: the owner's for a summon, else itself. */
export function turnCombatant<T>(combatant: T): T {
  const row = combatant as CombatantLike;
  return (anchorOf(row, row.parent) ?? row) as T;
}

/** The actor id whose turns are a summon's turns in this fight, else the id itself. */
export function turnActorId(combat: unknown, actorId: string): string {
  const fight = combat as CombatLike | null | undefined;
  const mine = Array.from(fight?.combatants ?? []).find(c => c.actor?.id === actorId);
  return (mine && anchorOf(mine, fight)?.actor?.id) || actorId;
}

type TurnEvent = (
  this: CombatLike,
  combatant: CombatantLike,
  ...context: unknown[]
) => Promise<unknown>;

/**
 * A summon has no turn of its own: run its turn start or end recoveries with its owner's. Foundry
 * also raises these events for the rows it passes over, so a summon's own event does nothing.
 */
export function withSummonTurnEvent(base: TurnEvent, period: 'turnStart' | 'turnEnd'): TurnEvent {
  return async function (this: CombatLike, combatant, ...context) {
    if (sharesTurn(combatant)) return;
    await base.call(this, combatant, ...context);
    for (const c of Array.from(this.combatants)) {
      if (summonFlag(c) !== combatant.id || c.isDefeated) continue;
      await c.recoverCombatUses?.([period]);
    }
  };
}

type Sorter = (a: CombatantLike, b: CombatantLike) => number;

/** Sort a summon right after its owner, whatever their initiatives say. */
export function sortWithSummons(base: Sorter): Sorter {
  return (a, b) => {
    const combat = a.parent ?? b.parent;
    const ownerA = anchorOf(a, combat);
    const ownerB = anchorOf(b, combat);
    const keyA = ownerA ?? a;
    const keyB = ownerB ?? b;
    // Two owners must never compare equal, or a summon could end up under the other one.
    if (keyA.id !== keyB.id) return base(keyA, keyB) || keyA.id.localeCompare(keyB.id);
    if (!ownerA && ownerB) return -1;
    if (ownerA && !ownerB) return 1;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  };
}

type Roller = (this: CombatLike, ids: string | string[], ...rest: unknown[]) => unknown;

/** Leave summons out of initiative rolls: they take their owner's number, so no card of their own. */
export function rollWithoutSummons(base: Roller): Roller {
  return function (this: CombatLike, ids, ...rest) {
    const list = typeof ids === 'string' ? [ids] : ids;
    return base.call(
      this,
      list.filter(id => !sharesTurn(this.combatants.get(id))),
      ...rest
    );
  };
}

/**
 * Move a turn that is about to land on a summon on to the next one, in the direction of travel.
 * Changes `data` (round and turn) in place; returns whether it did.
 */
export function passOverSummons(
  combat: CombatLike,
  data: { round?: number; turn?: number | null },
  options?: { direction?: number; worldTime?: { delta?: number } }
): boolean {
  const turns = combat.turns;
  if (data.turn === null || data.turn === undefined || !sharesTurn(turns[data.turn])) return false;
  const direction = options?.direction === -1 ? -1 : 1;
  const skip = (c: CombatantLike): boolean =>
    sharesTurn(c) || (direction === 1 && !!combat.settings?.skipDefeated && !!c.isDefeated);
  let round = data.round ?? combat.round;
  let turn = data.turn;
  // At most two passes over the order: a fight made of nothing but skipped rows stays where it is.
  for (let step = 0; step < turns.length * 2; step += 1) {
    turn += direction;
    if (turn >= turns.length) {
      turn = 0;
      round += 1;
    } else if (turn < 0) {
      // A summon never sorts first, so this is only reached with no eligible row before it.
      return false;
    }
    const candidate = turns[turn];
    if (candidate && !skip(candidate)) {
      data.round = round;
      data.turn = turn;
      if (options?.worldTime && combat.getTimeDelta) {
        options.worldTime.delta = combat.getTimeDelta(combat.round, combat.turn, round, turn);
      }
      return true;
    }
  }
  return false;
}

/** Whether Not Your Turn should let this move through: the user's summon, on its owner's turn. */
export function mayMoveOnOwnersTurn(token: TokenLike | null | undefined): boolean {
  if (!token?.isOwner) return false;
  const combat = g()?.combat;
  if (!combat?.started) return false;
  const owner = summonerOf(token.actor);
  if (!owner) return false;
  return sameActor(combat.combatant?.actor, owner);
}

type MoveHandler = ((token: TokenLike, ...rest: unknown[]) => unknown) & {
  [WRAPPED]?: boolean;
};

const WRAPPED = Symbol('foundry-mcp-bridge.summonMove');

/** Wrap Not Your Turn's move block so it lets a summon move on its owner's turn. */
export function installMoveException(): boolean {
  const { events } = Hooks as unknown as { events?: Record<string, { fn: MoveHandler }[]> };
  let wrapped = false;
  for (const entry of events?.preMoveToken ?? []) {
    const original = entry.fn;
    if (original[WRAPPED]) {
      wrapped = true;
      continue;
    }
    // The module's handler is anonymous: it is the one that reads its own settings.
    if (!String(original).includes('NotYourTurn')) continue;
    const replacement: MoveHandler = (token, ...rest) =>
      mayMoveOnOwnersTurn(token) ? undefined : original(token, ...rest);
    replacement[WRAPPED] = true;
    entry.fn = replacement;
    wrapped = true;
  }
  return wrapped;
}

function isActiveGM(): boolean {
  return g()?.user?.isActiveGM === true;
}

function combatsOf(token: TokenLike): CombatLike[] {
  const sceneId = token.parent?.id;
  return Array.from(g()?.combats ?? []).filter(c => !c.scene || c.scene.id === sceneId);
}

function ownerCombatant(combat: CombatLike, owner: ActorLike): CombatantLike | null {
  return Array.from(combat.combatants).find(c => sameActor(c.actor, owner)) ?? null;
}

function hitPoints(actor: ActorLike | null | undefined): number | null {
  const hp = actor?.system?.attributes?.hp;
  return hp?.max ? (hp.value ?? 0) : null;
}

function combatantName(token: TokenLike, owner: ActorLike): string {
  return `${token.name} (${owner.name.split(' ')[0]})`;
}

// Hooks fire in bursts (a summon of two creatures, a whole party added): one change at a time, so
// none of them adds a combatant another has just added.
let queue: Promise<unknown> = Promise.resolve();

function serial(task: () => Promise<unknown>): Promise<void> {
  const run = queue.then(async () => {
    await task();
  });
  queue = run.catch(error => {
    console.warn(`[${MODULE_ID}] Could not keep a summon with its owner:`, error);
  });
  return queue as Promise<void>;
}

/** Set on a token whose summon left the tracker at 0 hit points, so healing brings it back. */
const DOWNED_FLAG = 'summonDowned';

/**
 * A summon has one row per fight. An undo can put the old row back after one was already added, so
 * keep `keep` (else the first row under an owner) and remove the rest. Returns the rows left.
 */
async function dropExtraRows(
  combat: CombatLike,
  token: { id: string; sceneId: string | undefined },
  keep?: string
): Promise<CombatantLike[]> {
  const rows = Array.from(combat.combatants).filter(
    c => c.tokenId === token.id && c.sceneId === token.sceneId
  );
  // Rows the GM added by hand alone are the GM's business.
  const ours = rows.find(c => c.id === keep) ?? rows.find(c => summonFlag(c));
  if (rows.length < 2 || !ours || !rows.some(c => summonFlag(c))) return rows;
  await combat.deleteEmbeddedDocuments(
    'Combatant',
    rows.filter(c => c !== ours).map(c => c.id)
  );
  return [ours];
}

/**
 * Bring one summon token into line in the given fights. `add` puts it in a fight its owner is in;
 * without it only a row that is already there changes, so a row the GM removed stays removed.
 */
export async function syncSummon(
  token: TokenLike,
  { add = false, combats = combatsOf(token) }: { add?: boolean; combats?: CombatLike[] } = {}
): Promise<void> {
  const owner = summonerOf(token.actor);
  if (!owner) return;
  const hp = hitPoints(token.actor);
  const destroyed = hp !== null && hp <= 0;
  const downed = !!token.flags?.[MODULE_ID]?.[DOWNED_FLAG];
  for (const combat of combats) {
    const anchor = ownerCombatant(combat, owner);
    const own = await dropExtraRows(combat, { id: token.id, sceneId: token.parent?.id });
    if (destroyed) {
      // Only a summon this module put under its owner: the GM keeps what the GM added apart.
      const ids = own.filter(c => summonFlag(c)).map(c => c.id);
      if (ids.length) {
        await token.update?.({ [`flags.${MODULE_ID}.${DOWNED_FLAG}`]: true });
        await combat.deleteEmbeddedDocuments('Combatant', ids);
      }
      continue;
    }
    if (!anchor) continue;
    if (!own.length) {
      if (!add && !downed) continue;
      if (downed) await token.update?.({ [`flags.${MODULE_ID}.${DOWNED_FLAG}`]: false });
      await combat.createEmbeddedDocuments('Combatant', [
        {
          tokenId: token.id,
          sceneId: token.parent?.id,
          actorId: (token.actor as ActorLike).id,
          name: combatantName(token, owner),
          hidden: !!token.hidden,
          initiative: anchor.initiative,
          flags: { [MODULE_ID]: { [SUMMON_OF_FLAG]: anchor.id } },
        },
      ]);
      continue;
    }
    for (const c of own) {
      const data: Record<string, unknown> = {};
      if (summonFlag(c) !== anchor.id) {
        data[`flags.${MODULE_ID}.${SUMMON_OF_FLAG}`] = anchor.id;
        data.name = combatantName(token, owner);
      }
      if (c.initiative !== anchor.initiative) data.initiative = anchor.initiative;
      if (Object.keys(data).length) await c.update(data);
    }
  }
}

/**
 * The summon tokens on a fight's scenes, all of them or one owner's: the owner joined (`add`),
 * initiative changed, or the client has just loaded.
 */
export async function syncCombat(
  combat: CombatLike,
  { add = false, owner }: { add?: boolean; owner?: ActorLike } = {}
): Promise<void> {
  const scenes = Array.from(g()?.scenes ?? []);
  const inFight = new Set(Array.from(combat.combatants, c => c.sceneId));
  for (const scene of scenes) {
    if (combat.scene ? scene.id !== combat.scene.id : !inFight.has(scene.id)) continue;
    for (const token of Array.from(scene.tokens)) {
      if (owner && !sameActor(summonerOf(token.actor), owner)) continue;
      await syncSummon(token, { add, combats: [combat] });
    }
  }
}

/** A new combatant: a player character brings their summons, a summon hangs under its owner. */
async function onCombatant(combatant: CombatantLike): Promise<void> {
  const combat = combatant.parent;
  if (!combat) return;
  const actor = combatant.actor;
  if (actor?.type === 'character') await syncCombat(combat, { add: true, owner: actor });
  else if (combatant.token && summonerOf(actor)) {
    await syncSummon(combatant.token, { combats: [combat] });
  }
}

/** Remove the summons of an owner who has left the fight. */
async function dropOrphans(combat: CombatLike): Promise<void> {
  const ids = Array.from(combat.combatants)
    .filter(c => {
      const ownerId = summonFlag(c);
      return ownerId !== null && !combat.combatants.get(ownerId);
    })
    .map(c => c.id);
  if (ids.length) await combat.deleteEmbeddedDocuments('Combatant', ids);
}

/** A player's request to delete their summon's token. Only the summoner's owners may. */
export async function dismissSummon(data: unknown, senderId: unknown): Promise<boolean> {
  const message = data as { type?: unknown; sceneId?: string; tokenId?: string } | null;
  if (message?.type !== DISMISS_SOCKET_TYPE) return false;
  if (!isActiveGM() || typeof senderId !== 'string') return true;
  const sender = g().users?.get(senderId);
  const scene = g().scenes?.get(message.sceneId);
  const token = scene?.tokens?.get(message.tokenId);
  const owner = summonerOf(token?.actor);
  if (!token || !sender || !owner?.testUserPermission?.(sender, 'OWNER')) {
    console.warn(`[${MODULE_ID}] Refused to dismiss a token for user ${senderId}`);
    return true;
  }
  await token.delete?.();
  return true;
}

/** Ask for a summon to be dismissed: straight away for a GM, over the socket for a player. */
async function requestDismiss(token: TokenLike): Promise<void> {
  if (g().user?.isGM) {
    await token.delete?.();
    return;
  }
  if (!g().users?.activeGM) {
    ui.notifications?.warn('No Gamemaster is connected, so the summon cannot be dismissed now.');
    return;
  }
  g().socket?.emit(`module.${MODULE_ID}`, {
    type: DISMISS_SOCKET_TYPE,
    sceneId: token.parent?.id,
    tokenId: token.id,
  });
}

function addDismissButton(hud: unknown, element: HTMLElement): void {
  const app = hud as { object?: { document?: TokenLike }; document?: TokenLike } | null;
  const token = app?.object?.document ?? app?.document;
  const owner = summonerOf(token?.actor);
  if (!token || !owner?.testUserPermission?.(g().user, 'OWNER')) return;
  const column = element.querySelector('.col.left');
  if (!column || column.querySelector('[data-action="dismiss-summon"]')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'control-icon';
  button.dataset.action = 'dismiss-summon';
  button.dataset.tooltip = 'Dismiss summon';
  button.setAttribute('aria-label', 'Dismiss summon');
  button.innerHTML = '<i class="fa-solid fa-ban" inert></i>';
  button.addEventListener('click', event => {
    event.preventDefault();
    void requestDismiss(token).catch(error => {
      console.warn(`[${MODULE_ID}] Could not dismiss the summon:`, error);
    });
  });
  column.appendChild(button);
}

/** Indent summon rows in the tracker, so they read as part of the owner's turn. */
function markTrackerRows(app: unknown, element: HTMLElement): void {
  const combat = (app as { viewed?: CombatLike | null } | null)?.viewed;
  if (!combat) return;
  for (const row of Array.from(element.querySelectorAll<HTMLElement>('[data-combatant-id]'))) {
    const combatant = combat.combatants.get(row.dataset.combatantId ?? '');
    if (!sharesTurn(combatant)) continue;
    row.style.paddingLeft = '1.5rem';
    row.dataset.tooltip = "Acts on its owner's turn";
  }
}

/** Whether a create comes from a guarded undo or rollback (the change journal's marker). */
export function isRestore(options: unknown): boolean {
  const ns = (
    options as Record<string, { changeMode?: unknown; restore?: unknown } | undefined> | null
  )?.[MODULE_ID];
  // `restore` marks an undo planned from the change history, which applies in mode `apply`.
  return ns?.changeMode === 'undo' || ns?.changeMode === 'rollback' || ns?.restore === true;
}

/** A new summon token joins its owner's fights. An undo restores the rows itself. */
export function onCreateToken(token: TokenLike, options: unknown): Promise<void> {
  if (isRestore(options) || !isActiveGM()) return Promise.resolve();
  return serial(() => syncSummon(token, { add: true }));
}

/** A new row. A restored summon row wins over one added while the undo was running. */
export function onCreateCombatant(combatant: CombatantLike, options: unknown): Promise<void> {
  if (!isActiveGM()) return Promise.resolve();
  if (!isRestore(options) || !summonerOf(combatant.actor)) {
    return serial(() => onCombatant(combatant));
  }
  const { parent: combat, tokenId, sceneId, id } = combatant;
  if (!combat || !tokenId) return Promise.resolve();
  return serial(() => dropExtraRows(combat, { id: tokenId, sceneId: sceneId ?? undefined }, id));
}

/** The tokens showing this actor: its own for an unlinked one, else every linked one. */
function tokensOf(actor: ActorLike & { token?: TokenLike | null }): TokenLike[] {
  if (actor.token) return [actor.token];
  return Array.from(g()?.scenes ?? []).flatMap(scene =>
    Array.from(scene.tokens).filter(t => sameActor(t.actor, actor))
  );
}

/** Register everything. Every client needs it; only the active GM writes. */
export function installSummons(): void {
  const { Combat: combatConfig } = CONFIG as unknown as {
    Combat?: {
      documentClass?: {
        prototype?: {
          _sortCombatants?: Sorter;
          rollInitiative?: Roller;
          _onStartTurn?: TurnEvent;
          _onEndTurn?: TurnEvent;
        };
      };
    };
  };
  const prototype = combatConfig?.documentClass?.prototype;
  // Foundry runs these on the active GM's client only.
  if (prototype?._onStartTurn) {
    prototype._onStartTurn = withSummonTurnEvent(prototype._onStartTurn, 'turnStart');
  }
  if (prototype?._onEndTurn) {
    prototype._onEndTurn = withSummonTurnEvent(prototype._onEndTurn, 'turnEnd');
  }
  if (prototype?.rollInitiative) {
    prototype.rollInitiative = rollWithoutSummons(prototype.rollInitiative);
  }
  if (prototype?._sortCombatants) {
    // Foundry calls the sorter unbound, so the wrapper reads the fight from the combatants.
    const base = prototype._sortCombatants;
    prototype._sortCombatants = sortWithSummons(base);
    for (const combat of Array.from(g().combats ?? [])) combat.setupTurns?.();
  }

  const pass = (combat: unknown, data: unknown, options: unknown): void => {
    passOverSummons(
      combat as CombatLike,
      data as Parameters<typeof passOverSummons>[1],
      options as Parameters<typeof passOverSummons>[2]
    );
  };
  Hooks.on('combatTurn', pass);
  Hooks.on('combatRound', pass);

  Hooks.on('createToken', (token: TokenLike, options: unknown) => {
    void onCreateToken(token, options);
  });
  // A fight created with its combatants already in it (our own fight plan, an undone end) fires
  // no createCombatant for them.
  // An undo restores the rows itself: adding here would fight it, or bring back a removed row.
  Hooks.on('createCombat', (combat: CombatLike, options: unknown) => {
    const add = !isRestore(options);
    if (isActiveGM()) void serial(() => syncCombat(combat, { add }));
  });
  Hooks.on('createCombatant', (combatant: CombatantLike, options: unknown) => {
    void onCreateCombatant(combatant, options);
  });
  Hooks.on('updateCombatant', (combatant: CombatantLike, changes: unknown) => {
    const initiative = (changes as { initiative?: unknown } | null)?.initiative;
    const combat = combatant.parent;
    if (initiative === undefined || !isActiveGM() || !combat) return;
    void serial(() => syncCombat(combat));
  });
  Hooks.on('deleteCombatant', (combatant: CombatantLike) => {
    const combat = combatant.parent;
    if (isActiveGM() && combat) void serial(() => dropOrphans(combat));
  });
  Hooks.on('updateActor', (actor: unknown, changes: unknown) => {
    const hp = (changes as { system?: { attributes?: { hp?: unknown } } } | null)?.system
      ?.attributes?.hp;
    if (hp === undefined || !isActiveGM()) return;
    for (const token of tokensOf(actor as ActorLike & { token?: TokenLike | null })) {
      void serial(() => syncSummon(token));
    }
  });

  Hooks.on('renderTokenHUD', (hud: unknown, element: HTMLElement) => {
    addDismissButton(hud, element);
  });
  Hooks.on('renderCombatTracker', (app: unknown, element: HTMLElement) => {
    markTrackerRows(app, element);
  });

  g().socket?.on(`module.${MODULE_ID}`, (data: unknown, senderId?: unknown) => {
    void dismissSummon(data, senderId).catch(error => {
      console.warn(`[${MODULE_ID}] Could not dismiss a summon:`, error);
    });
  });

  installMoveException();
  if (isActiveGM()) {
    for (const combat of Array.from(g().combats ?? [])) void serial(() => syncCombat(combat));
  }
}
