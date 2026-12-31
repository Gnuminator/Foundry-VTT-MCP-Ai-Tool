/** The module's calls to the `notice-spots` request (the spots live on the AI Tool server, I-231). */
import type { NoticeClaimReply, NoticeRequest, NoticeSpot } from '@gnuminator/shared';

import { aiToolRequest } from './gm-helper-queries.js';

function call(request: NoticeRequest): Promise<unknown> {
  return aiToolRequest('notice-spots', request);
}

/** The Region ids with a ready spot, per scene, as last read. */
const ready = new Map<string, Set<string>>();

/** Whether this Region had a ready spot the last time the scene's spots were read. */
export function knownReady(sceneId: string, regionId: string): boolean {
  return ready.get(sceneId)?.has(regionId) ?? false;
}

export async function listSpots(sceneId: string): Promise<NoticeSpot[]> {
  const reply = (await call({ action: 'list', sceneId })) as { spots?: NoticeSpot[] };
  const spots = reply?.spots ?? [];
  ready.set(sceneId, new Set(spots.filter(s => !s.used).map(s => s.regionId)));
  return spots;
}

export async function saveSpot(spot: Omit<NoticeSpot, 'used'>, live?: string[]): Promise<void> {
  await call({ action: 'save', spot, ...(live ? { live } : {}) });
}

export async function removeSpot(sceneId: string, regionId: string): Promise<void> {
  await call({ action: 'remove', sceneId, regionId });
}

export async function claimSpot(
  request: Omit<Extract<NoticeRequest, { action: 'claim' }>, 'action'>
): Promise<NoticeClaimReply> {
  return (await call({ action: 'claim', ...request })) as NoticeClaimReply;
}
