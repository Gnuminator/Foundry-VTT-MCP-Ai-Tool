/**
 * The "my turn" strip (I-201): a small bar above the hotbar on a player's own screen, only while
 * one of their characters has the turn in a running fight. It shows the action, bonus action and
 * reaction and an End turn button, and asks once before a turn ends with the action unspent.
 *
 * The question is one `preUpdateCombat` check on the player's own client, so it covers every way
 * to end a turn: Foundry's own button, the Carousel Combat Tracker portraits (button and key),
 * Token Action HUD and the strip's button all go through `Combat#nextTurn`. A GM never sees the
 * strip or the question. Later slices add their own content inside the same bar.
 */
import { MODULE_ID } from './constants.js';
import { logInfo } from './log.js';
import { useFromMessage } from './spent-actions.js';
import {
  damageRow,
  forgetDamageMessage,
  hasDamage,
  holdDamage,
  loadDamage,
  noteDamageMessage,
  pruneDamage,
} from './my-turn-damage.js';
import {
  installReadyExpiry,
  openReadyDialog,
  readiedActors,
  readiedOf,
  readyOptions,
  readyRows,
  type ReadyActor,
} from './my-turn-ready.js';
import { trackUsage } from './usage-recorder.js';
import {
  addUse,
  beginTurn,
  canAct,
  emptyState,
  forCombat,
  isSlot,
  removeMessage,
  spentOf,
  type StripState,
} from './my-turn-strip-model.js';

const TURN_STRIP_SETTING = 'turnStrip';
const TURN_STRIP_ID = 'mcp-turn-strip';
/** A reload keeps the count of this turn. */
const STORAGE_KEY = `${MODULE_ID}.turnStrip`;

interface ActorLike {
  id?: string | null;
  name?: string;
  isOwner?: boolean;
  statuses?: { has(id: string): boolean };
}

interface CombatLike {
  id?: string | null;
  started?: boolean;
  round?: number;
  combatant?: { id?: string | null; name?: string; actor?: ActorLike | null } | null;
  nextTurn?: () => Promise<unknown>;
}

interface MyTurn {
  combat: CombatLike;
  actor: ActorLike & { id: string };
  name: string;
  /** One per character and round: the question is asked once in it. */
  key: string;
}

let state: StripState = emptyState();
/** Turns already asked about: a second End turn goes through. */
const asked = new Set<string>();
/** The turn whose question is on screen. */
let asking: string | null = null;
let installed = false;

/** Register the per-player setting. Call from the module `init` hook. */
export function registerTurnStripSetting(): void {
  game.settings.register(MODULE_ID, TURN_STRIP_SETTING, {
    name: 'AI Tool: My turn strip',
    hint: 'A small bar above the hotbar on your own turn, with your action, bonus action, reaction and End turn. It asks once if you end a turn with your action unused. On other turns it also shows the damage button, and the Now! button for an attack you have readied.',
    // Foundry 13+: follows the user to any computer.
    scope: 'user',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => refreshTurnStrip(),
  });
}

function enabled(): boolean {
  return game.settings.get(MODULE_ID, TURN_STRIP_SETTING) !== false;
}

function currentCombat(): CombatLike | null {
  return game.combat ?? null;
}

/** The running turn, if it belongs to a character of this player. Never for a GM. */
function myTurn(combat: CombatLike | null = currentCombat()): MyTurn | null {
  if (!game.user || game.user.isGM || !combat?.started) return null;
  const actor = combat.combatant?.actor;
  if (!actor?.id || !actor.isOwner) return null;
  return {
    combat,
    actor: actor as MyTurn['actor'],
    name: combat.combatant?.name ?? actor.name ?? 'your character',
    key: `${combat.id}:${combat.round}:${actor.id}`,
  };
}

function save(): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ state, asked: [...asked] }));
  } catch {
    // Storage full or blocked: the count just does not survive a reload.
  }
}

function load(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as {
      state?: StripState;
      asked?: string[];
    } | null;
    if (saved?.state?.actors) state = saved.state;
    for (const key of saved?.asked ?? []) asked.add(key);
  } catch {
    // An unreadable note is the same as none.
  }
}

/** Keep the count in step with the fight: a new fight starts over, a new own turn resets. */
function sync(): MyTurn | null {
  const combat = currentCombat();
  if (!combat?.started) return null;
  if (state.combatId !== combat.id) asked.clear();
  state = forCombat(state, combat.id ?? null);
  const turn = myTurn(combat);
  if (turn) beginTurn(state, turn.actor.id, combat.round ?? 0);
  return turn;
}

/**
 * preUpdateCombat: the first End turn of a turn with the action unused is held back and asked
 * about in the strip. Only forward moves count (`direction`), so the turn index Foundry rewrites
 * when initiative is rolled is left alone.
 */
function holdEndTurn(
  combat: CombatLike,
  changes: { turn?: unknown; round?: unknown },
  options: { direction?: number },
  userId: string
): boolean {
  if (userId !== game.user?.id || options?.direction !== 1) return true;
  if (changes?.turn === undefined && changes?.round === undefined) return true;
  if (!enabled()) return true;
  const turn = myTurn(combat);
  if (!turn || combat.id !== currentCombat()?.id) return true;
  sync();
  if (spentOf(state, turn.actor.id).action || !canAct(turn.actor)) return true;
  if (asked.has(turn.key)) {
    asking = null;
    return true;
  }
  asked.add(turn.key);
  asking = turn.key;
  save();
  trackUsage('action', 'module.turn-strip.asked');
  refreshTurnStrip({ pulse: true });
  return false;
}

async function endTurn(): Promise<void> {
  const turn = myTurn();
  if (!turn) return;
  try {
    await turn.combat.nextTurn?.();
  } catch (error) {
    console.warn(`[${MODULE_ID}] Turn strip could not end the turn:`, error);
  }
  refreshTurnStrip();
}

function button(label: string, extra: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `mcp-turn-strip-button ${extra}`.trim();
  el.textContent = label;
  el.addEventListener('click', onClick);
  return el;
}

function text(className: string, value: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = value;
  return el;
}

/**
 * The strip; with no turn of your own it holds only the damage button (an opportunity attack) and
 * a readied attack's Now! button.
 */
function draw(turn: MyTurn | null, pulse: boolean): HTMLElement {
  const bar = document.createElement('div');
  bar.id = TURN_STRIP_ID;
  bar.className = 'mcp-turn-strip';
  bar.setAttribute('role', 'status');
  const damage = damageRow(() => refreshTurnStrip());
  if (damage) bar.append(damage);
  bar.append(...readyRows(currentCombat(), id => spentOf(state, id).reaction));
  if (!turn) return bar;
  if (asking === turn.key) {
    if (pulse) bar.classList.add('mcp-turn-strip-pulse');
    bar.append(
      text('mcp-turn-strip-question', 'You still have your action.'),
      button('Keep my turn', 'mcp-turn-strip-primary', () => {
        asking = null;
        trackUsage('action', 'module.turn-strip.keep');
        refreshTurnStrip();
      }),
      button('End turn', '', () => {
        trackUsage('action', 'module.turn-strip.end-anyway');
        void endTurn();
      })
    );
    return bar;
  }
  const spent = spentOf(state, turn.actor.id);
  const marker = (label: string, used: boolean): HTMLSpanElement => {
    const el = text(
      used ? 'mcp-turn-strip-slot mcp-turn-strip-spent' : 'mcp-turn-strip-slot',
      label
    );
    el.title = used ? `${label}: used` : `${label}: not used`;
    return el;
  };
  bar.append(
    text('mcp-turn-strip-title', `Your turn: ${turn.name}`),
    marker('Action', spent.action),
    marker('Bonus action', spent.bonus),
    marker('Reaction', spent.reaction)
  );
  const actor = turn.actor as ReadyActor;
  if (!spent.action && canAct(actor) && !readiedOf(actor) && readyOptions(actor).length) {
    bar.append(
      button('Ready', '', () => {
        openReadyDialog(actor, turn.combat).catch(error => {
          console.warn(`[${MODULE_ID}] Turn strip could not open Ready:`, error);
        });
      })
    );
  }
  bar.append(button('End turn', '', () => void endTurn()));
  return bar;
}

/** Draw, redraw or remove the strip for the fight as it stands. */
function refreshTurnStrip({ pulse = false }: { pulse?: boolean } = {}): void {
  try {
    const turn = enabled() ? sync() : null;
    // Used through the sheet while the question was open: the question is moot.
    if (asking && (asking !== turn?.key || spentOf(state, turn.actor.id).action)) {
      asking = null;
    }
    pruneDamage(currentCombat());
    const old = document.getElementById(TURN_STRIP_ID);
    if (!turn && !(enabled() && (hasDamage() || readiedActors(currentCombat()).length))) {
      old?.remove();
      return;
    }
    const bar = draw(turn, pulse);
    if (old) old.replaceWith(bar);
    else {
      const bottom = document.getElementById('ui-bottom');
      if (bottom) bottom.prepend(bar);
      else document.body.append(bar);
    }
    save();
  } catch (error) {
    console.warn(`[${MODULE_ID}] Turn strip could not draw:`, error);
  }
}

/** A usage card for one of this player's characters counts against its action slots. */
function noteUse(message: unknown): void {
  const combat = currentCombat();
  if (!combat?.started) return;
  const use = useFromMessage(message, combat.id ?? null, Date.now());
  if (!use || !isSlot(use.activation)) return;
  const actor = game.actors?.get(use.actorId) as ActorLike | undefined;
  if (!actor?.isOwner) return;
  sync();
  addUse(state, use.actorId, { activation: use.activation, messageId: use.messageId });
  save();
}

/**
 * The damage button. With Dice So Nice it is held back while the dice roll, so the total does not
 * spoil the player's own roll; it is noted at once, so a damage roll meanwhile still settles it.
 */
function noteDamage(message: { id?: string; type?: string }): void {
  const dice = (game as { dice3d?: { waitFor3DAnimationByMessageID(id: string): unknown } }).dice3d;
  if (dice && message.type === 'attack' && message.id) {
    holdDamage(message.id, dice.waitFor3DAnimationByMessageID(message.id), () =>
      refreshTurnStrip()
    );
  }
  if (noteDamageMessage(message, currentCombat())) refreshTurnStrip();
}

/** Every player client. A GM client registers nothing to show. */
export function installTurnStrip(): void {
  if (installed) return;
  installed = true;
  // Also on the GM's client: it cleans up after an owner who is not logged in.
  installReadyExpiry();
  if (game.user?.isGM) return;
  load();
  loadDamage();
  const redraw = (): void => refreshTurnStrip();
  Hooks.on('preUpdateCombat', holdEndTurn);
  Hooks.on('createChatMessage', (message: { id?: string; type?: string }) => {
    try {
      noteUse(message);
    } catch (error) {
      console.warn(`[${MODULE_ID}] Turn strip could not read a use:`, error);
    }
    redraw();
    try {
      noteDamage(message);
    } catch (error) {
      console.warn(`[${MODULE_ID}] Turn strip could not read a roll:`, error);
    }
  });
  Hooks.on('deleteChatMessage', (message: { id?: string }) => {
    if (message?.id) {
      removeMessage(state, message.id);
      forgetDamageMessage(message.id);
    }
    save();
    redraw();
  });
  for (const hook of [
    'createCombat',
    'updateCombat',
    'deleteCombat',
    'createCombatant',
    'updateCombatant',
    'deleteCombatant',
    'updateActor',
    'createActiveEffect',
    'deleteActiveEffect',
    'canvasReady',
  ]) {
    Hooks.on(hook, redraw);
  }
  redraw();
  logInfo(`[${MODULE_ID}] My turn strip ready`);
}
