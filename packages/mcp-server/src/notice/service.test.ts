import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VaultStore } from '../vault/store.js';
import { NoticeService, parseSpot } from './service.js';

const SCENE = 'ssssssssssssssss';
const REGION = 'rrrrrrrrrrrrrrrr';
const HERO = 'aaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbb';

let dataDir: string;
let notice: NoticeService;

const spot = {
  sceneId: SCENE,
  regionId: REGION,
  sense: 'prc',
  dc: 13,
  text: 'The floor sounds hollow here.',
} as const;

function claim(actorId: string, prc: number, inv = 0): ReturnType<NoticeService['handle']> {
  return notice.handle({
    action: 'claim',
    sceneId: SCENE,
    regionId: REGION,
    actorId,
    actorName: 'Hero',
    prc,
    inv,
  });
}

beforeEach(async () => {
  dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'notice-'));
  notice = new NoticeService({
    store: new VaultStore({ dataDir }),
    worldIds: { current: (): Promise<string> => Promise.resolve('test-world') },
    now: (): number => 0,
  });
});

afterEach(async () => {
  await fsp.rm(dataDir, { recursive: true, force: true });
});

describe('notice spots', () => {
  it('gives the line to the first who qualifies, and only once', async () => {
    await notice.handle({ action: 'save', spot });
    // Too low: nothing changes and the spot stays ready.
    expect(await claim(OTHER, 10)).toEqual({ claimed: false });
    expect(await claim(HERO, 14)).toEqual({ claimed: true, text: spot.text });
    expect(await claim(OTHER, 20)).toEqual({ claimed: false });
    const { spots } = (await notice.handle({ action: 'list', sceneId: SCENE })) as {
      spots: Array<{ used?: { actorId: string } }>;
    };
    expect(spots[0]?.used?.actorId).toBe(HERO);
  });

  it('a named spot ignores the score and only that character gets it', async () => {
    await notice.handle({ action: 'save', spot: { ...spot, only: HERO, onlyName: 'Hero' } });
    expect(await claim(OTHER, 30)).toEqual({ claimed: false });
    expect(await claim(HERO, 1)).toMatchObject({ claimed: true });
  });

  it('reads the sense the spot names', async () => {
    await notice.handle({ action: 'save', spot: { ...spot, sense: 'inv' } });
    expect(await claim(HERO, 20, 12)).toEqual({ claimed: false });
    expect(await claim(HERO, 8, 13)).toMatchObject({ claimed: true });
  });

  it('saving again makes a used spot ready; removing takes it away', async () => {
    await notice.handle({ action: 'save', spot });
    await claim(HERO, 14);
    await notice.handle({ action: 'save', spot });
    expect(await claim(OTHER, 14)).toMatchObject({ claimed: true });
    expect(await notice.handle({ action: 'remove', sceneId: SCENE, regionId: REGION })).toEqual({
      removed: true,
    });
    expect(await notice.handle({ action: 'list', sceneId: SCENE })).toEqual({ spots: [] });
    expect(await claim(HERO, 20)).toEqual({ claimed: false });
  });

  it('a full scene drops only the spots whose box is gone', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `r${String(i).padStart(15, '0')}`);
    for (const regionId of ids) {
      await notice.handle({ action: 'save', spot: { ...spot, regionId } });
    }
    await expect(notice.handle({ action: 'save', spot })).rejects.toThrow(/100/);
    await expect(notice.handle({ action: 'save', spot, live: ids })).rejects.toThrow(/100/);
    await notice.handle({ action: 'save', spot, live: [...ids.slice(1), REGION] });
    const { spots } = (await notice.handle({ action: 'list', sceneId: SCENE })) as {
      spots: Array<{ regionId: string }>;
    };
    expect(spots).toHaveLength(100);
    expect(spots.some(s => s.regionId === ids[0])).toBe(false);
  });

  it('refuses a bad spot and an unknown action', async () => {
    expect(() => parseSpot({ ...spot, text: '  ' })).toThrow(/notice/i);
    expect(() => parseSpot({ ...spot, dc: 0 })).toThrow(/difficulty/);
    expect(() => parseSpot({ ...spot, regionId: '../x' })).toThrow(/regionId/);
    await expect(notice.handle({ action: 'drop' })).rejects.toThrow(/list/);
  });
});
