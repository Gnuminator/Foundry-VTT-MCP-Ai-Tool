/**
 * Give a spell's effect to friends (I-196): a player targets friends and casts, and the effect
 * lands with no Apply and no GM click; the cast card shows the party's faces to click otherwise.
 *
 * Writes happen on the active GM's client only. The auto-give reads the targets dnd5e recorded on
 * the card; a face click asks over the module socket, and the GM client checks that the sender
 * wrote that card, that the effect is that card's own, that the target is a friend and that the
 * count fits the cast. The effect data is what the card's own Apply button would make, so it is
 * tied to the caster's Concentration, and the change journal records it (Undo).
 *
 * `giveSpellEffect` is the shared "give this effect" function (I-211, I-205 and
 * `apply-spell-effect-tool` can use it).
 */
import { changeJournal } from './change-journal.js';
import { MODULE_ID } from './constants.js';
import { UNKNOWN_CREATURE, tokenNameForPlayers } from './player-visibility.js';

export const SPELL_GIVE_SOCKET = 'spell-give';
export const SPELL_GIVE_NOTE_SOCKET = 'spell-give-note';
export const SPELL_GIVE_SETTING = 'giveSpellEffects';
/** Flag on a given effect: `flags.<module>.given = <card uuid>`. */
export const GIVEN_FLAG = 'given';

const MYSTERY_IMG = 'icons/svg/mystery-man.svg';

const HOSTILE = -1;
const FRIENDLY = 1;

/** Harmful spells that carry no attack or save: never given by a click. */
const HARMFUL: ReadonlySet<string> = new Set(['hex', 'hunters-mark', 'bane']);

/** What a given spell adds, in words, where it can be said in one line. */
export const BONUS_TEXT: Readonly<Record<string, string>> = {
  bless: '+1d4 on attacks and saves',
  guidance: '+1d4 on one ability check',
  resistance: '+1d4 on one saving throw',
};

export interface EffectDoc {
  id: string;
  uuid: string;
  name?: string;
  system?: { origin?: { message?: string | null; activity?: string | null } | null };
  flags?: Record<string, unknown>;
  update: (data: unknown) => Promise<unknown>;
}

export interface ActorDoc {
  id: string;
  uuid: string;
  name: string;
  img?: string;
  type?: string;
  hasPlayerOwner?: boolean;
  effects: Iterable<EffectDoc> & { get(id: string): EffectDoc | undefined };
  createEmbeddedDocuments(type: string, data: unknown[]): Promise<unknown>;
  deleteEmbeddedDocuments(type: string, ids: string[]): Promise<unknown>;
}

export interface ActivityDoc {
  type?: string;
  uuid?: string;
  actor?: ActorDoc | null;
  item?: { type?: string; name?: string; system?: { identifier?: string } } | null;
  target?: {
    affects?: { type?: string; count?: number | string | null };
    template?: { type?: string };
  };
  range?: { units?: string };
  applicableEffects?: Array<{ getEffect: () => Promise<SourceEffect | null> }> | null;
}

export interface SourceEffect {
  uuid: string;
  name?: string;
}

export interface CardDoc {
  id: string;
  uuid: string;
  type?: string;
  author?: { id?: string } | null;
  speaker?: { scene?: string | null };
  system?: {
    concentration?: string | null;
    targets?: Array<{ actor?: string; token?: string; name?: string }> | null;
    level?: number;
  };
  getAssociatedActivity?: (options?: unknown) => ActivityDoc | null | undefined;
  getAssociatedActor?: () => ActorDoc | null | undefined;
}

interface TokenDoc {
  hidden?: boolean;
  disposition?: number;
  name?: string;
  texture?: { src?: string };
  actor?: ActorDoc | null;
  /** The token on the canvas, when this client shows its scene. */
  object?: { visible?: boolean } | null;
}

type Outcome = { ok: true } | { ok: false; reason: string };

interface GameLike {
  user: { id: string; isGM?: boolean };
  users: { activeGM?: { id: string } | null; get(id: string): { isGM?: boolean } | undefined };
  settings: { get(ns: string, key: string): unknown };
  actors: {
    party?: { system?: { members?: Array<{ actor?: ActorDoc | null }> } } | null;
  };
  messages?: { get(id: string): CardDoc | undefined };
  scenes?: { get(id: string): { tokens: Iterable<TokenDoc> } | undefined };
  socket?: { emit(channel: string, data: unknown): void } | null;
}

const g = (): GameLike => game as unknown as GameLike;

const byUuid = async (uuid: string): Promise<ActorDoc | TokenDoc | null> => {
  const resolve = (globalThis as { fromUuid?: (u: string) => Promise<unknown> }).fromUuid;
  return (await resolve?.(uuid)) ?? null;
};

export function isEnabled(): boolean {
  try {
    return g().settings.get(MODULE_ID, SPELL_GIVE_SETTING) !== false;
  } catch {
    return true;
  }
}

/** The card's activity, scaled to the slot it was cast at. */
export function activityOf(card: CardDoc): ActivityDoc | null {
  return card.getAssociatedActivity?.({ scaled: true }) ?? null;
}

/** Whether this cast is a buff for others: a utility activity with effects, no attack or save. */
export function isGivableActivity(activity: ActivityDoc | null | undefined): boolean {
  const item = activity?.item;
  if (activity?.type !== 'utility' || !item) return false;
  if (item.type !== 'spell' && item.type !== 'feat') return false;
  if (HARMFUL.has(item.system?.identifier ?? '')) return false;
  const affects = activity.target?.affects?.type ?? '';
  if (!['ally', 'creature', 'willing'].includes(affects)) return false;
  if (activity.target?.template?.type) return false;
  if (activity.range?.units === 'self') return false;
  // One effect only: a spell that offers a choice needs a step this card does not have yet.
  return (activity.applicableEffects?.length ?? 0) === 1;
}

/** How many creatures the cast reaches; null when the spell sets no number. */
export function reachOf(activity: ActivityDoc): number | null {
  const count = Number(activity.target?.affects?.count);
  return Number.isFinite(count) && count > 0 ? count : null;
}

/** The members of the primary party. */
function partyMembers(): ActorDoc[] {
  const members = g().actors.party?.system?.members ?? [];
  return members.map(m => m.actor).filter((a): a is ActorDoc => !!a);
}

function sceneTokens(card: CardDoc): TokenDoc[] {
  const id = card.speaker?.scene;
  const scene = id ? g().scenes?.get(id) : undefined;
  return scene ? [...scene.tokens] : [];
}

/**
 * The friends who can get a face: the party, plus friendly tokens on the cast's scene. A hidden
 * token is left out.
 */
export function friendsOf(card: CardDoc): ActorDoc[] {
  const friends = new Map(partyMembers().map(a => [a.uuid, a]));
  for (const token of sceneTokens(card)) {
    if (token.hidden || token.disposition !== FRIENDLY || !token.actor) continue;
    // A party member's linked token is the member already.
    if (!friends.has(token.actor.uuid)) friends.set(token.actor.uuid, token.actor);
  }
  return [...friends.values()];
}

/**
 * The name and picture the reader knows this creature by: the actor's for the party, else the
 * token's. A player sees a name only when the token shows it to them (else "Unknown creature"),
 * so a friendly stranger's name never shows on their card.
 */
export function faceOf(
  card: CardDoc,
  actor: ActorDoc,
  forPlayer = !g().user.isGM
): { name: string; img: string } {
  if (partyMembers().some(a => a.uuid === actor.uuid)) {
    return { name: actor.name, img: actor.img ?? '' };
  }
  const token = sceneTokens(card).find(t => t.actor?.uuid === actor.uuid);
  const img = token?.texture?.src ?? actor.img ?? '';
  if (!forPlayer) return { name: token?.name ?? actor.name, img };
  const owned = actor.hasPlayerOwner === true;
  if (token) return { name: tokenNameForPlayers(token, owned), img };
  return owned ? { name: actor.name, img } : { name: UNKNOWN_CREATURE, img: MYSTERY_IMG };
}

/** Whether this player may see a face for a creature that does not hold the buff yet. */
export function isKnownHere(card: CardDoc, actor: ActorDoc): boolean {
  if (g().user.isGM) return true;
  if (partyMembers().some(a => a.uuid === actor.uuid)) return true;
  if ((actor as { isOwner?: boolean }).isOwner) return true;
  return sceneTokens(card).some(
    t => t.actor?.uuid === actor.uuid && !t.hidden && t.object?.visible === true
  );
}

/** Whether this actor may be given the card's effect. */
export function isFriend(card: CardDoc, actor: ActorDoc): boolean {
  const tokens = sceneTokens(card).filter(t => t.actor?.uuid === actor.uuid);
  if (tokens.some(t => t.disposition === HOSTILE)) return false;
  if (actor.type === 'character') return true;
  return friendsOf(card).some(a => a.uuid === actor.uuid);
}

/** The effects on this actor that came from this card. */
export function givenEffects(card: CardDoc, actor: ActorDoc): EffectDoc[] {
  return [...actor.effects].filter(e => e.system?.origin?.message === card.uuid);
}

/**
 * Everyone who has the card's effect: the party, every creature on the cast's scene (hidden or
 * not) and the targets the card recorded. The count and the faces both come from this list.
 */
export function holders(card: CardDoc): ActorDoc[] {
  const all = new Map(partyMembers().map(a => [a.uuid, a]));
  for (const token of sceneTokens(card)) {
    if (token.actor && !all.has(token.actor.uuid)) all.set(token.actor.uuid, token.actor);
  }
  const sync = (globalThis as { fromUuidSync?: (u: string) => ActorDoc | null }).fromUuidSync;
  for (const target of card.system?.targets ?? []) {
    if (!target.actor || all.has(target.actor)) continue;
    const actor = sync?.(target.actor);
    if (actor?.effects) all.set(actor.uuid, actor);
  }
  return [...all.values()].filter(a => givenEffects(card, a).length > 0);
}

/** Whether the cast's Concentration has ended (a cast without Concentration never ends so). */
export function concentrationEnded(card: CardDoc): boolean {
  const id = card.system?.concentration;
  if (!id) return false;
  return !card.getAssociatedActor?.()?.effects.get(id);
}

/** The activity an effect came from, or null when it is gone or cannot be read from here. */
function originActivity(
  sync: ((u: string) => ActivityDoc | null) | undefined,
  uuid: string | null | undefined
): ActivityDoc | null {
  if (!uuid) return null;
  try {
    return sync?.(uuid) ?? null;
  } catch {
    return null;
  }
}

/** Someone else's same buff already on this actor, described, or null. */
function sameBuffFrom(
  card: CardDoc,
  actor: ActorDoc,
  activity: ActivityDoc,
  source: SourceEffect,
  forPlayer: boolean
): string | null {
  const identifier = activity.item?.system?.identifier;
  const sync = (globalThis as { fromUuidSync?: (u: string) => ActivityDoc | null }).fromUuidSync;
  for (const effect of actor.effects) {
    const origin = effect.system?.origin;
    if (!origin || origin.message === card.uuid) continue;
    const theirs = originActivity(sync, origin.activity);
    const same = identifier
      ? theirs?.item?.system?.identifier === identifier
      : effect.name === source.name;
    if (!same) continue;
    // The caster's own recast refreshes the effect (dnd5e's Apply does the same).
    const casterUuid = activity.actor?.uuid;
    if (theirs?.actor && theirs.actor.uuid === casterUuid) continue;
    const who = theirs?.actor ? faceOf(card, theirs.actor, forPlayer).name : 'someone else';
    return `${faceOf(card, actor, forPlayer).name} already has ${activity.item?.name ?? 'it'} from ${who}.`;
  }
  return null;
}

interface TrayElement {
  chatMessage: CardDoc;
  _prepareEffectData(
    effect: unknown,
    actor: ActorDoc
  ): Promise<{ action: 'create' | 'update'; data: Record<string, unknown> }>;
}

/**
 * The effect data as dnd5e's own effect tray builds it: Concentration, scaling and slot level.
 * Using dnd5e's method keeps the rules dnd5e's.
 */
async function effectDataFor(
  card: CardDoc,
  source: SourceEffect,
  actor: ActorDoc
): Promise<{ action: 'create' | 'update'; data: Record<string, unknown> }> {
  const Tray = (
    globalThis as { customElements?: { get(name: string): (new () => TrayElement) | undefined } }
  ).customElements?.get('effect-application');
  if (!Tray) throw new Error("dnd5e's effect tray is not available");
  const tray = new Tray();
  tray.chatMessage = card;
  return tray._prepareEffectData(source, actor);
}

/**
 * Give the card's effect to one actor. GM clients only; every refusal says why. `forPlayer` says
 * who reads the reason, so a hidden name stays hidden from them.
 */
export async function giveSpellEffect(
  card: CardDoc,
  actor: ActorDoc,
  forPlayer = false
): Promise<Outcome> {
  const activity = activityOf(card);
  if (!activity || !isGivableActivity(activity)) {
    return { ok: false, reason: 'This cast has no effect to give.' };
  }
  const name = activity.item?.name ?? 'The spell';
  if (concentrationEnded(card)) {
    return { ok: false, reason: `Concentration ended. ${name} is off everyone.` };
  }
  if (!isFriend(card, actor)) {
    return {
      ok: false,
      reason: `${faceOf(card, actor, forPlayer).name} is not a friend: ${name} is for allies.`,
    };
  }
  if (givenEffects(card, actor).length) return { ok: true };
  const reach = reachOf(activity);
  if (reach !== null && holders(card).length >= reach) {
    return {
      ok: false,
      reason: `${name} reaches ${reach} at this slot level. Click someone off first.`,
    };
  }
  const source = await activity.applicableEffects?.[0]?.getEffect();
  if (!source) return { ok: false, reason: `${name}'s effect could not be read.` };
  const same = sameBuffFrom(card, actor, activity, source, forPlayer);
  if (same) return { ok: false, reason: same };
  let { action, data } = await effectDataFor(card, source, actor);
  if (action === 'update') {
    // A recast: the old buff may be on its way out with the old Concentration. Updating it would
    // lose the new one, so finish taking it off and make a fresh effect.
    const existing = actor.effects.get(String(data._id));
    if (!existing || isEnding(existing)) {
      if (existing) await removeQuietly(actor, existing.id);
      ({ action, data } = await effectDataFor(card, source, actor));
    }
  }
  const flags = { [MODULE_ID]: { [GIVEN_FLAG]: card.uuid } };
  const written = { ...data, flags: { ...(data.flags as object), ...flags } };
  if (action === 'update') {
    const existing = actor.effects.get(String(data._id));
    if (!existing)
      return {
        ok: false,
        reason: `${name} could not be put on ${faceOf(card, actor, forPlayer).name}.`,
      };
    await existing.update(written);
  } else {
    await actor.createEmbeddedDocuments('ActiveEffect', [written]);
  }
  return { ok: true };
}

/** Whether what this effect depends on (the old Concentration) is gone. */
function isEnding(effect: EffectDoc): boolean {
  const on = (effect.flags?.dnd5e as { dependentOn?: string } | undefined)?.dependentOn;
  if (!on) return false;
  const sync = (globalThis as { fromUuidSync?: (u: string) => unknown }).fromUuidSync;
  return !sync?.(on);
}

async function removeQuietly(actor: ActorDoc, id: string): Promise<void> {
  try {
    await actor.deleteEmbeddedDocuments('ActiveEffect', [id]);
  } catch (error) {
    // Foundry took it off first.
    console.warn(`[${MODULE_ID}] The old effect was already gone:`, error);
  }
}

/** Take the card's effect off one actor. GM clients only. */
async function takeSpellEffect(card: CardDoc, actor: ActorDoc): Promise<Outcome> {
  const ids = givenEffects(card, actor).map(e => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  return { ok: true };
}

// One write at a time, so two clicks cannot both take the last place.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    // Its own change group: one Undo takes back this cast, not the change before it.
    changeJournal.breakGroup();
    try {
      return await work();
    } finally {
      changeJournal.breakGroup();
    }
  });
  queue = next.catch(() => undefined);
  return next;
}

function isActiveGm(): boolean {
  return g().users.activeGM?.id === g().user.id;
}

/** The tokens targeted at the cast that are friends get the effect. Returns the refusals. */
async function giveToTargets(card: CardDoc): Promise<string[]> {
  const targets = card.system?.targets ?? [];
  // The refusals go to the card's author.
  const forPlayer = !g().users.get(card.author?.id ?? '')?.isGM;
  return inTurn(async () => {
    const refusals: string[] = [];
    for (const target of targets) {
      const doc = target.token ? await byUuid(target.token) : null;
      const token = doc && 'actor' in doc ? doc : null;
      const actor = token?.actor ?? (target.actor ? await byUuid(target.actor) : null);
      if (!actor || !('effects' in actor)) continue;
      // An enemy among the targets is not an ally to be refused out loud: the card asks instead.
      if (token?.disposition === HOSTILE || !isFriend(card, actor)) continue;
      try {
        const outcome = await giveSpellEffect(card, actor, forPlayer);
        if (!outcome.ok) refusals.push(outcome.reason);
      } catch (error) {
        console.warn(`[${MODULE_ID}] Could not give a buff:`, error);
        refusals.push(
          `${faceOf(card, actor, forPlayer).name} did not get it. Click their face to try again.`
        );
      }
    }
    return [...new Set(refusals)];
  });
}

/** Say something to one user, here or over the socket. */
function tell(userId: string | undefined, text: string): void {
  if (!userId || userId === g().user.id) {
    ui.notifications?.warn(text);
    return;
  }
  g().socket?.emit(`module.${MODULE_ID}`, { type: SPELL_GIVE_NOTE_SOCKET, userId, text });
}

/**
 * A face click from another client, handled by the active GM. The sender id is the one Foundry's
 * server attached; only the card's author (or a GM) may change it.
 */
export async function onSpellGiveRequest(data: unknown, senderId: unknown): Promise<boolean> {
  const message = data as {
    type?: unknown;
    messageId?: unknown;
    actorUuid?: unknown;
    take?: unknown;
  } | null;
  if (message?.type !== SPELL_GIVE_SOCKET) return false;
  if (!isEnabled() || !isActiveGm() || typeof senderId !== 'string') return true;
  const sender = g().users.get(senderId);
  const card =
    typeof message.messageId === 'string' ? g().messages?.get(message.messageId) : undefined;
  if (!sender || !card || (!sender.isGM && card.author?.id !== senderId)) {
    console.warn(`[${MODULE_ID}] Refused to give a spell effect for user ${senderId}`);
    if (sender) tell(senderId, 'Only the caster or the GM can change this card.');
    return true;
  }
  const actor = typeof message.actorUuid === 'string' ? await byUuid(message.actorUuid) : null;
  if (!actor || !('effects' in actor)) return true;
  try {
    const outcome = await changeHolder(card, actor, message.take === true, !sender.isGM);
    if (!outcome.ok) tell(senderId, outcome.reason);
  } catch (error) {
    console.warn(`[${MODULE_ID}] Could not change a buff:`, error);
    tell(senderId, 'That did not work. Try the face again.');
  }
  return true;
}

/** Give or take on this GM client, one write at a time. */
export function changeHolder(
  card: CardDoc,
  actor: ActorDoc,
  take: boolean,
  forPlayer = false
): Promise<Outcome> {
  return inTurn(() =>
    take ? takeSpellEffect(card, actor) : giveSpellEffect(card, actor, forPlayer)
  );
}

/** A face click: write here as the active GM, else ask the active GM. */
export async function clickFace(card: CardDoc, actor: ActorDoc, take: boolean): Promise<void> {
  if (isActiveGm()) {
    const outcome = await changeHolder(card, actor, take);
    if (!outcome.ok) tell(undefined, outcome.reason);
    return;
  }
  if (!g().users.activeGM) {
    ui.notifications?.warn('No Gamemaster is connected, so this cannot be done now.');
    return;
  }
  g().socket?.emit(`module.${MODULE_ID}`, {
    type: SPELL_GIVE_SOCKET,
    messageId: card.id,
    actorUuid: actor.uuid,
    take,
  });
}

/** The active GM's auto-give when a cast card with targets appears. */
export async function onCardCreated(card: CardDoc): Promise<void> {
  if (!isEnabled() || !isActiveGm() || card.type !== 'usage') return;
  if (!card.system?.targets?.length) return;
  const activity = activityOf(card);
  if (!activity || !isGivableActivity(activity)) return;
  // A buff is given for the party's side only: an enemy caster's card is left alone.
  const caster = card.getAssociatedActor?.();
  if (!caster || !isFriend(card, caster)) return;
  const refusals = await giveToTargets(card);
  for (const reason of refusals) tell(card.author?.id, reason);
}
