/**
 * "You are hit. Cast Shield?" (I-203, part B), a trial for the characters a world setting names.
 *
 * When a monster's attack roll hits one of them while the reaction is unspent and a slot is left, a
 * small bar above the hotbar on that player's own screen says whether Shield would turn the hit
 * into a miss. Cast Shield casts it (part A, self-spells.ts, puts the +5 AC on). It never holds the
 * game: the bar goes away when the attacker rolls damage, the turn moves on, the attack card is
 * deleted or the reaction is used.
 *
 * The player's client does the comparing: it receives every chat message, a private GM roll too.
 * Only reactions used through Foundry are counted, the same limit as the other ledgers.
 */
import { MODULE_ID } from './constants.js';
import { logInfo } from './log.js';
import { canAct } from './my-turn-strip-model.js';
import { useFromMessage } from './spent-actions.js';
import { trackUsage } from './usage-recorder.js';

const SHIELD_PROMPT_SETTING = 'shieldPromptCharacters';
const SHIELD_PROMPT_ID = 'mcp-shield-prompt';
/** A reload remembers the reactions used this round. */
const STORAGE_KEY = `${MODULE_ID}.shieldPrompt`;
const SHIELD_BONUS = 5;

interface SlotLike {
  value?: number;
  level?: number;
}

interface ShieldActivityLike {
  type?: string;
  use?: (
    usage: Record<string, unknown>,
    dialog: Record<string, unknown>,
    message: Record<string, unknown>
  ) => Promise<unknown>;
}

interface ItemLike {
  type?: string;
  system?: {
    identifier?: string;
    method?: string;
    prepared?: number | boolean;
    activities?: Iterable<ShieldActivityLike>;
  };
}

export interface PromptActor {
  id: string;
  uuid: string;
  name?: string;
  isOwner?: boolean;
  statuses?: { has(id: string): boolean };
  items: Iterable<ItemLike>;
  system?: {
    attributes?: { ac?: { value?: number }; hp?: { value?: number } };
    spells?: Record<string, SlotLike | undefined>;
  };
}

interface TargetLike {
  actor?: string;
  ac?: number | null;
}

interface AttackRollLike {
  total?: number;
  isCritical?: boolean;
  isFumble?: boolean;
}

export interface AttackMessageLike {
  id?: string;
  type?: string;
  speaker?: { actor?: string | null; token?: string | null; scene?: string | null; alias?: string };
  whisper?: unknown[];
  blind?: boolean;
  rolls?: AttackRollLike[];
  system?: { targets?: TargetLike[] };
}

interface SlotChoice {
  key: string;
  left: number;
  label: string;
}

interface Verdict {
  /** True when +5 AC turns this hit into a miss. */
  stops: boolean;
  slot: SlotChoice;
}

/** The lowest slot that can pay for Shield, or null when none is left. */
export function lowestSlot(actor: PromptActor): SlotChoice | null {
  const spells = actor.system?.spells ?? {};
  const found: Array<{ key: string; level: number; left: number }> = [];
  for (let level = 1; level <= 9; level++) {
    const left = spells[`spell${level}`]?.value ?? 0;
    if (left > 0) found.push({ key: `spell${level}`, level, left });
  }
  const pact = spells.pact;
  if ((pact?.value ?? 0) > 0) {
    found.push({ key: 'pact', level: pact?.level ?? 1, left: pact?.value ?? 0 });
  }
  const best = found.sort((a, b) => a.level - b.level)[0];
  if (!best) return null;
  const kind = best.key === 'pact' ? 'pact' : `level ${best.level}`;
  return {
    key: best.key,
    left: best.left,
    label: `${best.left} ${kind} ${best.left === 1 ? 'slot' : 'slots'} left`,
  };
}

/** The character's Shield spell that can be cast now; matched on the identifier, never the name. */
export function findShield(actor: PromptActor): ItemLike | null {
  for (const item of actor.items) {
    if (item.type !== 'spell' || item.system?.identifier !== 'shield') continue;
    // A wizard's spell that is not prepared cannot be cast (method "spell", prepared 0).
    if (item.system.method === 'spell' && !item.system.prepared) continue;
    return item;
  }
  return null;
}

/**
 * What this attack means for this character: null when nothing should show (not an attack on them,
 * a miss, no Shield, no slot, cannot act).
 */
export function judgeAttack(message: AttackMessageLike, actor: PromptActor): Verdict | null {
  if (message.type !== 'attack') return null;
  const roll = message.rolls?.[0];
  const target = message.system?.targets?.find(t => t.actor === actor.uuid);
  if (!roll || typeof roll.total !== 'number' || !target || roll.isFumble) return null;
  // The AC the attack card itself judges by; a fully covered target (null) is not hit.
  if (target.ac === null) return null;
  const ac = target.ac ?? actor.system?.attributes?.ac?.value;
  if (typeof ac !== 'number') return null;
  if (!roll.isCritical && roll.total < ac) return null;
  if (!canAct(actor) || !findShield(actor)) return null;
  const slot = lowestSlot(actor);
  if (!slot) return null;
  return { stops: !roll.isCritical && roll.total < ac + SHIELD_BONUS, slot };
}

/** The names (or ids) the world setting lists. */
export function parseNames(value: unknown): string[] {
  return typeof value === 'string'
    ? value
        .split(',')
        .map(name => name.trim().toLowerCase())
        .filter(Boolean)
    : [];
}

export function isNamed(actor: { id: string; name?: string }, names: readonly string[]): boolean {
  return names.includes(actor.id.toLowerCase()) || names.includes((actor.name ?? '').toLowerCase());
}

interface UserLike {
  id?: string | null;
  isGM?: boolean;
  character?: { id?: string | null } | null;
}

/**
 * Whether this user is the one who plays the character: the user it is assigned to; if nobody has
 * it, any player who owns it. Never a GM.
 */
export function isItsPlayer(
  actor: PromptActor,
  user: UserLike | null | undefined,
  users: Iterable<UserLike>
): boolean {
  if (!user || user.isGM || !actor.isOwner) return false;
  const assigned = [...users].filter(u => !u.isGM && u.character?.id === actor.id);
  return assigned.length === 0 || assigned.some(u => u.id === user.id);
}

interface Hit {
  attackId: string | null;
  attackerId: string | null;
  attackerTokenId: string | null;
  attacker: string;
  /** True when Shield would turn this hit into a miss. */
  stops: boolean;
  /** Dismissed: it never draws the bar again, but still waits for its own damage roll. */
  quiet?: boolean;
}

export interface Open {
  /** The hits still waiting for their damage. */
  hits: Hit[];
  actorId: string;
  slot: SlotChoice;
}

/**
 * A second hit on the same character before the first one's damage (Multiattack): every hit is
 * counted, so each damage roll takes out its own, and Cast Shield stays while one can be stopped.
 */
export function addHit(current: Open | null, next: Open): Open {
  if (current?.actorId !== next.actorId) return next;
  return { ...next, hits: [...current.hits, ...next.hits] };
}

/** OK and Take the hit: the bar goes, the hits stay counted. */
export function quieten(current: Open): Open {
  return { ...current, hits: current.hits.map(hit => ({ ...hit, quiet: true })) };
}

/**
 * The hit the bar speaks about: of those not dismissed, the newest one Shield can stop, else the
 * newest. Undefined means no bar.
 */
export function shownHit(open: Open): Hit | undefined {
  const loud = open.hits.filter(hit => !hit.quiet);
  return [...loud].reverse().find(hit => hit.stops) ?? loud[loud.length - 1];
}

/**
 * Take out the oldest hit that `is` matches (the same object when none does). Null when no hit is
 * left. When the last one Shield could stop is gone, the rest go quiet.
 */
export function removeHit(current: Open, is: (hit: Hit) => boolean): Open | null {
  const index = current.hits.findIndex(is);
  if (index < 0) return current;
  const hits = current.hits.filter((_, i) => i !== index);
  if (hits.length === 0) return null;
  const left = { ...current, hits };
  const stoppable = (hit: Hit): boolean => hit.stops && !hit.quiet;
  return current.hits.some(stoppable) && !hits.some(stoppable) ? quieten(left) : left;
}

let open: Open | null = null;
/** Characters whose reaction is used, with the message that used it. */
let spent = new Map<string, string>();
let spentCombat: string | null = null;
let installed = false;

/** Register the world setting. Call from the module `init` hook. */
export function registerShieldPromptSetting(): void {
  game.settings.register(MODULE_ID, SHIELD_PROMPT_SETTING, {
    name: 'AI Tool: Shield prompt for',
    hint: 'A trial: the characters (names, comma separated) who get a "Cast Shield?" bar when a monster hits them. Empty turns it off. Target the character before the attack roll.',
    scope: 'world',
    config: true,
    type: String,
    default: '',
    onChange: () => {
      close();
    },
  });
}

function names(): string[] {
  return parseNames(game.settings.get(MODULE_ID, SHIELD_PROMPT_SETTING));
}

function save(): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ combat: spentCombat, spent: [...spent] }));
  } catch {
    // Storage full or blocked: a used reaction is just not remembered over a reload.
  }
}

function load(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as {
      combat?: string | null;
      spent?: Array<[string, string]>;
    } | null;
    spentCombat = saved?.combat ?? null;
    spent = new Map(saved?.spent ?? []);
  } catch {
    // An unreadable note is the same as none.
  }
}

/** A new fight starts everybody over. */
function syncCombat(): void {
  const id = game.combat?.id ?? null;
  if (id === spentCombat) return;
  spentCombat = id;
  spent.clear();
  save();
}

function close(): void {
  open = null;
  document.getElementById(SHIELD_PROMPT_ID)?.remove();
}

function dismiss(): void {
  if (!open) return;
  open = quieten(open);
  draw(open);
}

/** A hit is over (its damage was rolled, or its card deleted): redraw what is left, or close. */
function drop(is: (hit: Hit) => boolean): void {
  if (!open) return;
  const left = removeHit(open, is);
  if (left === open) return;
  if (!left) return close();
  open = left;
  draw(open);
}

function inFight(actorId: string): boolean {
  if (!game.combat?.started) return false;
  return [...game.combat.combatants].some(
    (c: { actor?: { id?: string | null } | null }) => c.actor?.id === actorId
  );
}

interface TokenLike {
  name?: string;
  hidden?: boolean;
  /** Foundry's token name display mode; 30 (hover) and 50 (always) show it to everyone. */
  displayName?: number;
  actor?: { statuses?: { has(id: string): boolean } } | null;
}

/**
 * The name the bar may use: never one the player could not already read. A public attack card shows
 * the speaker's name; a private roll shows nothing, so then only a token name the map shows to
 * everyone. A hidden or invisible attacker is "Something".
 */
export function attackerName(
  message: AttackMessageLike,
  token: TokenLike | null | undefined
): string {
  if (token?.hidden || token?.actor?.statuses?.has('invisible')) return 'Something';
  const secret = Boolean(message.whisper?.length) || Boolean(message.blind);
  if (!secret) return message.speaker?.alias || token?.name || 'Something';
  const shown = token?.displayName === 30 || token?.displayName === 50;
  return (shown && token?.name) || 'Something';
}

function attackerToken(speaker: AttackMessageLike['speaker']): TokenLike | null {
  if (!speaker?.scene || !speaker.token) return null;
  return game.scenes?.get(speaker.scene)?.tokens?.get(speaker.token) ?? null;
}

/** An attack roll arrived: show the bar if it hits one of the named characters this player plays. */
function onAttack(message: AttackMessageLike): void {
  const listed = names();
  if (listed.length === 0) return;
  const attackerId = message.speaker?.actor ?? null;
  // Only a monster's attack: another character's friendly fire is not asked about.
  const attacker = attackerId ? (game.actors?.get(attackerId) as { type?: string }) : null;
  if (attacker?.type === 'character') return;
  syncCombat();
  for (const target of message.system?.targets ?? []) {
    const actor = target.actor
      ? (fromUuidSync(target.actor) as unknown as PromptActor | null)
      : null;
    if (!actor || !isNamed(actor, listed)) continue;
    if (!isItsPlayer(actor, game.user, game.users)) continue;
    if (spent.has(actor.id) || !inFight(actor.id)) continue;
    const verdict = judgeAttack(message, actor);
    if (!verdict) continue;
    open = addHit(open, {
      hits: [
        {
          attackId: message.id ?? null,
          attackerId,
          attackerTokenId: message.speaker?.token ?? null,
          attacker: attackerName(message, attackerToken(message.speaker)),
          stops: verdict.stops,
        },
      ],
      actorId: actor.id,
      slot: verdict.slot,
    });
    draw(open);
    trackUsage('action', 'module.shield-prompt.shown');
    return;
  }
}

/** A usage card for a reaction: that character's reaction is used until their turn starts. */
function noteUse(message: unknown): void {
  if (!game.combat?.started) return;
  const use = useFromMessage(message, game.combat.id ?? null, Date.now());
  if (use?.activation !== 'reaction') return;
  syncCombat();
  spent.set(use.actorId, use.messageId ?? '');
  save();
  if (open?.actorId === use.actorId) close();
}

async function castShield(prompt: Open): Promise<void> {
  close();
  const actor = game.actors?.get(prompt.actorId) as unknown as PromptActor | undefined;
  const item = actor ? findShield(actor) : null;
  const activity = [...(item?.system?.activities ?? [])].find(a => a.type === 'utility');
  if (!activity?.use) {
    ui.notifications?.warn('AI Tool: could not find Shield to cast. Use your sheet.');
    return;
  }
  trackUsage('action', 'module.shield-prompt.cast');
  try {
    // No dialog: the lowest free slot, and part A puts the +5 AC on.
    await activity.use(
      { consume: { spellSlot: true }, spell: { slot: prompt.slot.key } },
      { configure: false },
      {}
    );
  } catch (error) {
    console.warn(`[${MODULE_ID}] Shield prompt could not cast Shield:`, error);
    ui.notifications?.warn('AI Tool: could not cast Shield. Use your sheet.');
  }
}

function button(label: string, extra: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `mcp-shield-prompt-button ${extra}`.trim();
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

function draw(prompt: Open): void {
  document.getElementById(SHIELD_PROMPT_ID)?.remove();
  const hit = shownHit(prompt);
  if (!hit) return;
  const bar = document.createElement('div');
  bar.id = SHIELD_PROMPT_ID;
  bar.className = 'mcp-shield-prompt';
  bar.setAttribute('role', 'alert');
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-shield-halved';
  icon.setAttribute('aria-hidden', 'true');
  bar.append(icon);
  if (hit.stops) {
    bar.append(
      text(
        'mcp-shield-prompt-text',
        `${hit.attacker} hits you. Shield would make it miss. ${prompt.slot.label}.`
      ),
      button('Cast Shield', 'mcp-shield-prompt-primary', () => void castShield(prompt)),
      button('Take the hit', '', () => {
        trackUsage('action', 'module.shield-prompt.take-hit');
        dismiss();
      })
    );
  } else {
    bar.append(
      text('mcp-shield-prompt-text', `${hit.attacker} hits you. Shield would not stop this one.`),
      button('OK', '', () => dismiss())
    );
  }
  const bottom = document.getElementById('ui-bottom');
  if (bottom) bottom.prepend(bar);
  else document.body.append(bar);
}

/** Two unlinked goblins share an actor id, so the token must match too when both have one. */
export function fromAttacker(
  speaker: AttackMessageLike['speaker'],
  attack: { attackerId: string | null; attackerTokenId: string | null }
): boolean {
  if (speaker?.actor !== attack.attackerId) return false;
  return !speaker?.token || !attack.attackerTokenId || speaker.token === attack.attackerTokenId;
}

/** Every player client. A GM client shows nothing. */
export function installShieldPrompt(): void {
  if (installed || game.user?.isGM) return;
  installed = true;
  load();
  Hooks.on('createChatMessage', (message: unknown) => {
    try {
      const chat = message as AttackMessageLike;
      noteUse(message);
      // The hit landed: the moment for Shield is gone.
      if (chat.type === 'damage') drop(hit => fromAttacker(chat.speaker, hit));
      if (chat.type === 'attack') onAttack(chat);
    } catch (error) {
      console.warn(`[${MODULE_ID}] Shield prompt could not read a message:`, error);
    }
  });
  Hooks.on('deleteChatMessage', (message: { id?: string }) => {
    for (const [actorId, messageId] of spent) {
      if (messageId === message?.id) spent.delete(actorId);
    }
    save();
    drop(hit => hit.attackId === message?.id);
  });
  Hooks.on(
    'updateCombat',
    (
      combat: {
        id?: string | null;
        combatant?: { actor?: { id?: string | null } | null } | null;
      },
      changes: { turn?: unknown; round?: unknown }
    ) => {
      if (changes?.turn === undefined && changes?.round === undefined) return;
      close();
      syncCombat();
      const actorId = combat.combatant?.actor?.id;
      // The reaction comes back when their own turn starts.
      if (actorId && spent.delete(actorId)) save();
    }
  );
  Hooks.on('deleteCombat', () => {
    close();
    syncCombat();
  });
  logInfo(`[${MODULE_ID}] Shield prompt ready`);
}
