/**
 * Notice (I-231): a marked place on a map tells the first character with a sharp enough passive
 * score one line, privately. The wire shapes of the module-only `notice-spots` request.
 *
 * The spot's text and difficulty live in the backend's GM vault, never in the Foundry world: a
 * player's browser receives every document and setting of a world, even a GM-only one. Foundry
 * holds only a plain Region with a neutral name, and this record points at it by id.
 */

/** Which passive score a spot reads from the sheet. */
export type NoticeSense = 'prc' | 'inv';

export const NOTICE_TEXT_MAX = 600;
export const NOTICE_DC_MAX = 40;

/** A spot as the GM's window and the trigger see it. */
export interface NoticeSpot {
  sceneId: string;
  /** The id of the Region on that scene (the box the characters walk into). */
  regionId: string;
  sense: NoticeSense;
  /** Passive score needed; ignored when `only` is set. */
  dc: number;
  /** Only this actor notices it, whatever their score. */
  only?: string;
  onlyName?: string;
  /** Hint 1: the line the character notices. */
  text: string;
  /** Set once a character got the line; saving the spot again clears it. */
  used?: { actorId: string; actorName: string; at: string };
}

/** The arguments of `notice-spots`. */
export type NoticeRequest =
  | { action: 'list'; sceneId: string }
  /** `live`: the Region ids on the spot's scene, so a full scene can drop spots whose box is gone. */
  | { action: 'save'; spot: Omit<NoticeSpot, 'used'>; live?: string[] }
  | { action: 'remove'; sceneId: string; regionId: string }
  | {
      action: 'claim';
      sceneId: string;
      regionId: string;
      actorId: string;
      actorName: string;
      /** The actor's passive score in the spot's sense, read at the moment of walking in. */
      prc: number;
      inv: number;
    };

export type NoticeClaimReply = { claimed: true; text: string } | { claimed: false };
