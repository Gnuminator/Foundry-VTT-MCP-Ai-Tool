/**
 * The module's GM gate answers a non-GM client with `{ success: false, error: 'Access denied' }`
 * as a reply, not an error. Every tool that reads that reply must pass the reason on instead of
 * crashing on the missing data or blaming a missing journal.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { runDirectWrite } from '../direct-write-timeout.js';
import { makeLogger } from '../test-support/make-tool-harness.js';
import { clearSystemCache } from '../utils/system-detection.js';

import { ActorCreationTools } from './actor-creation.js';
import { CampaignManagementTools } from './campaign-management.js';
import { DnD5eNpcTools } from './dnd5e/npc.js';
import { QuestCreationTools } from './quest-creation.js';

const REFUSAL = { success: false, error: 'Access denied' };
type Query = { query: (method: string) => Promise<unknown> };
const client: Query = {
  query: (method: string): Promise<unknown> =>
    Promise.resolve(method === 'foundry-mcp-bridge.getWorldInfo' ? { system: 'dnd5e' } : REFUSAL),
};
const logger = makeLogger();
const quests = (): QuestCreationTools =>
  new QuestCreationTools({ foundryClient: client as any, logger });

const NPC = {
  name: 'Test',
  size: 'medium',
  creatureType: 'beast',
  cr: 1,
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  hpAverage: 10,
  hpFormula: '2d8',
  acMode: 'default',
};

const calls: [string, () => Promise<unknown>][] = [
  [
    'link-quest-to-npc',
    (): Promise<unknown> =>
      quests().handleLinkQuestToNPC({ journalId: 'j1', npcName: 'Ireena', relationship: 'ally' }),
  ],
  ['list-journals', (): Promise<unknown> => quests().handleListJournals({})],
  ['search-journals', (): Promise<unknown> => quests().handleSearchJournals({ searchQuery: 'x' })],
  [
    'create-actor-from-compendium',
    (): Promise<unknown> =>
      new ActorCreationTools({
        foundryClient: client as any,
        logger,
      }).handleCreateActorFromCompendium({ packId: 'p', itemId: 'i', names: ['Goblin'] }),
  ],
  [
    'create-campaign-dashboard',
    (): Promise<unknown> =>
      new CampaignManagementTools(client as any, logger).handleCreateCampaignDashboard({
        campaignTitle: 'T',
        campaignDescription: 'D',
        template: 'five-part-adventure',
      }),
  ],
  [
    'dnd5e-create-npc',
    (): Promise<unknown> =>
      new DnD5eNpcTools({ foundryClient: client as any, logger }).handleCreateNpc(NPC),
  ],
];

afterEach(() => clearSystemCache());

describe('a GM-gate refusal', () => {
  it.each(calls)('is passed on by %s', async (_name, call) => {
    await expect(call()).rejects.toThrow('Foundry refused: Access denied');
  });

  it('says nothing was changed when the world check gets no answer', async () => {
    const failing: Query = {
      query: (): Promise<unknown> =>
        Promise.reject(new Error('Query timeout: foundry-mcp-bridge.getWorldInfo')),
    };
    const tools = new DnD5eNpcTools({ foundryClient: failing as any, logger });
    await expect(
      runDirectWrite('dnd5e-create-npc', () => tools.handleCreateNpc(NPC))
    ).rejects.toThrow('nothing was changed');
  });
});
