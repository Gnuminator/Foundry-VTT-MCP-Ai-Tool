import { MODULE_ID } from '../constants.js';
import * as shared from './shared.js';
import { PersistentCreatureIndex } from './creature-index.js';
import { effectImg } from '../systems/core.js';
import { sameDnd5eSize } from '../systems/dnd5e/sizes.js';
import type {
  CompendiumSearchResult,
  EnhancedCreatureIndex,
  DnD5eCreatureIndex,
  CompendiumEntryFull,
} from './types.js';

/**
 * Compendium search + document-lookup domain for `FoundryDataAccess`.
 *
 * Three surfaces:
 *   - {@link searchCompendium}, name search across packs, with an optional
 *     enhanced creature-index fast path for filtered Actor searches.
 *   - {@link listCreaturesByCriteria}, structured creature filtering, backed by
 *     the persistent enhanced index (or a text-search fallback when it's off).
 *   - {@link getCompendiumDocumentFull}, one document hydrated with its system
 *     data, items, and effects.
 *
 * The enhanced creature index is opt-in via the `enableEnhancedCreatureIndex`
 * setting; when it's off (the default), both search methods use plain pack-index
 * text matching. The {@link PersistentCreatureIndex} is injected so the index can
 * be built/queried without the facade.
 */
/**
 * dnd5e 6 Item fields the server's search summaries read (spell level and school, weapon
 * damage, armor type and AC, rarity, price). dnd5e's own index holds only `container`,
 * `identifier` and `source`, so they are requested for an Item pack once a search matches
 * a name in it. Rarity is `rarity` in older pack data and the `rarities` list in data
 * written by dnd5e 6.
 */
export const ITEM_SUMMARY_FIELDS = [
  'system.level',
  'system.school',
  'system.damage.base',
  'system.type.value',
  'system.armor.value',
  'system.rarity',
  'system.rarities',
  'system.price',
];

/**
 * How long a search waits for the summary fields. The bridge's query timeout is 10 s, and a
 * common word ("potion") on a licensed world can match most Item packs, which a slow host
 * (the Pi) may not re-index in time. Past the budget the search returns the plain entries;
 * Foundry still finishes the requests, so the next search has the summaries.
 */
export const SUMMARY_FIELDS_BUDGET_MS = 4000;

/**
 * Packs indexed at once when a search finds some without an index. Foundry indexes every pack
 * when the world loads, so this is mostly packs added or re-created since; the cap keeps a
 * slow host from getting one request per pack in the same moment.
 */
export const INDEX_CONCURRENCY = 6;

/** The parts of a compendium pack the index search reads. */
interface IndexedPack {
  metadata: { id: string; type: string };
  indexed: boolean;
  getIndex(options: { fields?: string[] }): Promise<unknown>;
}

/** A pack as the name search walks it. */
interface SearchPack extends IndexedPack {
  metadata: { id: string; type: string; label: string };
  index: { values(): Iterable<unknown>; get(id: string): unknown };
}

/** Most results a name search returns. */
const SEARCH_RESULT_CAP = 50;

/** A name search's kept results and how many matched before the cut. */
export interface CompendiumSearchPage {
  results: CompendiumSearchResult[];
  total: number;
}

/** Creature criteria shared by the structured search and its text fallback. */
export interface CreatureCriteria {
  challengeRating?: number | { min?: number; max?: number };
  creatureType?: string;
  size?: string;
  hasSpells?: boolean;
  hasLegendaryActions?: boolean;
  limit?: number;
}

/** Filters of a compendium name search (creature-aware for Actor packs). */
export interface SearchFilters {
  challengeRating?: number | { min?: number; max?: number };
  creatureType?: string;
  size?: string;
  alignment?: string;
  hasLegendaryActions?: boolean;
  spellcaster?: boolean;
}

/** What the creature queries answer for one creature (enhanced index or text fallback). */
export interface CreatureHit {
  id?: string;
  name: string;
  type?: string;
  img?: string;
  pack: string;
  packLabel: string;
  description?: string;
  hasImage?: boolean;
  summary?: string;
  system?: Record<string, unknown>;
  creatureType?: string;
  size?: string;
  hitPoints?: number;
  armorClass?: number;
  hasSpells?: boolean;
  alignment?: string;
  challengeRating?: number;
  hasLegendaryActions?: boolean;
}

/** The pack and criteria summary that goes with a creature list. */
export interface CreatureSearchSummary {
  packsSearched: number;
  topPacks: Array<{ id: string; label: string; priority: number }>;
  totalCreaturesFound: number;
  resultsByPack: Record<string, number>;
  criteria: CreatureCriteria;
  indexMetadata?: { totalIndexedCreatures: number; searchMethod: string };
  fallback?: boolean;
  searchMethod?: string;
}

/** A pack index entry as the search reads it (Foundry's index holds only what was requested). */
interface IndexEntry {
  _id?: string;
  name?: string;
  type?: string;
  img?: string;
  description?: string;
  system?: unknown;
}

/** The creature fields of an Actor index entry's `system` that ranking reads. */
interface IndexedCreatureSystem {
  details?: { type?: { value?: string }; cr?: number };
  type?: { value?: string };
  cr?: number;
}

/** The parts of a compendium document, its items and effects that the full lookup reads. */
interface CompendiumDocLike {
  id?: string;
  name?: string;
  toObject(): unknown;
  type?: string;
  img?: string;
  system?: unknown;
  items?: Array<{ id: string; name: string; type: string; img?: string; system?: unknown }>;
  effects?: Array<
    ActiveEffect & { label?: string; disabled?: boolean; duration?: unknown; name?: string }
  >;
}

/** An index entry whose name matched, with the result built from its plain index data. */
interface NameHit {
  pack: SearchPack;
  entry: { _id?: string };
  result: CompendiumSearchResult;
}

/**
 * How long a creature query waits for the enhanced index. The bridge answers within 10 s, but a
 * build (the first load after a module update, or after a compendium change) takes 37 s on the
 * PC and longer on the Pi, so a query that would wait it out says so instead (#283 review low 2).
 */
export const INDEX_WAIT_MS = 8000;

/** What a creature query answers while the index builds; the build carries on. */
export const INDEX_BUILDING_MESSAGE =
  'The creature index is building (after a module update or a compendium change). Try again in a minute.';

/** Thrown by the creature list and the filtered Actor search while the index builds. */
class CreatureIndexBuildingError extends Error {
  constructor() {
    super(INDEX_BUILDING_MESSAGE);
    this.name = 'CreatureIndexBuildingError';
  }
}

export class CompendiumDataAccess {
  /** Summary field requests still running, by pack id: concurrent searches share one. */
  private summaryInFlight = new Map<string, Promise<void>>();

  constructor(private persistentIndex: PersistentCreatureIndex) {}

  /**
   * Search compendium packs for entries whose name contains every query term
   * (case-insensitive, AND semantics). `packType` restricts to one document type
   * (Scene packs are always excluded). Creature filters without a `packType` mean
   * Actor packs; with the enhanced index on they are answered from it. Results are
   * sorted exact-match-first and capped at {@link SEARCH_RESULT_CAP}.
   */
  async searchCompendium(
    query: string,
    packType?: string,
    filters?: SearchFilters
  ): Promise<CompendiumSearchResult[]> {
    return (await this.searchCompendiumWithTotal(query, packType, filters)).results;
  }

  /** {@link searchCompendium} plus the number of matches before the cut. */
  async searchCompendiumWithTotal(
    query: string,
    packType?: string,
    filters?: SearchFilters
  ): Promise<CompendiumSearchPage> {
    if (!query || typeof query !== 'string' || query.trim().length < 2) {
      throw new Error('Search query must be a string with at least 2 characters');
    }

    const creatureFilters = hasCreatureFilters(filters) ? filters : undefined;
    const type = packType || (creatureFilters ? 'Actor' : undefined);

    // Fast path: a filtered Actor search is served straight from the enhanced
    // creature index when it's enabled. Returns null to fall through to basic search.
    if (creatureFilters && type === 'Actor') {
      const enhanced = await this.tryEnhancedActorSearch(query, creatureFilters);
      if (enhanced) return enhanced;
    }

    return this.basicNameSearch(query, type, filters);
  }

  /**
   * Plain pack-index name search: the default path when the enhanced index is
   * off, and the fallback when an enhanced attempt fails. Every match is collected
   * before the sort and the cut, so a match in a late pack is not lost.
   */
  private async basicNameSearch(
    query: string,
    packType?: string,
    filters?: SearchFilters,
    cap: number = SEARCH_RESULT_CAP
  ): Promise<CompendiumSearchPage> {
    const searchTerms = searchTermsOf(query);

    // Name matches against each pack's plain index
    const hits: NameHit[] = [];
    for (const pack of await this.loadIndexes(this.searchablePacks(packType))) {
      try {
        for (const entry of Array.from(pack.index.values())) {
          try {
            const typedEntry = entry as IndexEntry | undefined;
            if (
              !typedEntry?.name ||
              typeof typedEntry.name !== 'string' ||
              typedEntry.name.trim().length === 0
            ) {
              continue;
            }

            if (!this.nameMatchesAllTerms(typedEntry.name, searchTerms)) {
              continue;
            }

            // Creature-aware name filtering for filtered Actor searches.
            if (
              filters &&
              this.shouldApplyFilters(typedEntry, filters) &&
              pack.metadata.type === 'Actor' &&
              !this.passesActorNameFilters(typedEntry, filters)
            ) {
              continue;
            }

            hits.push({
              pack,
              entry: entry as NameHit['entry'],
              result: this.toIndexResult(typedEntry, pack),
            });
          } catch (entryError) {
            console.warn(
              `[${MODULE_ID}] Error processing entry in pack ${pack.metadata.id}:`,
              entryError
            );
          }
        }
      } catch (error) {
        console.warn(`[${MODULE_ID}] Failed to search pack ${pack.metadata.id}:`, error);
      }
    }

    hits.sort((a, b) => this.compareSearchResults(a.result, b.result, filters, query));
    const kept = hits.slice(0, cap);

    // Summary fields only for the Item packs of the kept entries, at once, within the budget
    const itemPacks = [...new Set(kept.map(hit => hit.pack))].filter(
      pack => pack.metadata.type === 'Item'
    );
    if (itemPacks.length > 0) {
      const loaded = await withinBudget(
        Promise.all(itemPacks.map(pack => this.loadSummaryFields(pack))),
        SUMMARY_FIELDS_BUDGET_MS
      );
      if (!loaded) {
        console.warn(
          `[${MODULE_ID}] Summary fields for ${itemPacks.length} pack(s) took over ` +
            `${SUMMARY_FIELDS_BUDGET_MS} ms; returning plain entries (the next search has them)`
        );
      }
    }

    // A fresh index may hold a new object for the entry; the old one still has the name
    const results = kept.map(({ pack, entry }) =>
      this.toIndexResult(pack.index.get(entry._id ?? '') ?? entry, pack)
    );
    return { results, total: hits.length };
  }

  /** Packs eligible for a search: type-matched (when given) and never Scenes. */
  private searchablePacks(packType?: string): SearchPack[] {
    return Array.from(game.packs.values()).filter(pack => {
      if (packType && pack.metadata.type !== packType) return false;
      return pack.metadata.type !== 'Scene';
    });
  }

  /** True when every search term is a substring of the (lower-cased) name. */
  private nameMatchesAllTerms(name: string, searchTerms: string[]): boolean {
    const lower = name.toLowerCase();
    return searchTerms.every(term => !!term && typeof term === 'string' && lower.includes(term));
  }

  /**
   * The packs whose plain index is ready, indexing the others {@link INDEX_CONCURRENCY} at a
   * time. A pack that fails to index is left out of the search.
   */
  private async loadIndexes(packs: SearchPack[]): Promise<SearchPack[]> {
    const ready = await mapWithLimit(packs, INDEX_CONCURRENCY, async pack => {
      try {
        if (!pack.indexed) await pack.getIndex({});
        return pack;
      } catch (error) {
        console.warn(`[${MODULE_ID}] Failed to index pack ${pack.metadata.id}:`, error);
        return null;
      }
    });
    return ready.filter((pack): pack is SearchPack => pack !== null);
  }

  /**
   * Add {@link ITEM_SUMMARY_FIELDS} to an Item pack's index. Foundry returns at once when
   * the pack already holds them, and asks again after anything replaced its indexed
   * fields, so no cache is kept here; a request still running is shared. On failure the
   * results keep their plain entries.
   */
  private loadSummaryFields(pack: IndexedPack): Promise<void> {
    const id = pack.metadata.id;
    const running = this.summaryInFlight.get(id);
    if (running) return running;
    const request = (async (): Promise<void> => {
      try {
        await pack.getIndex({ fields: ITEM_SUMMARY_FIELDS });
      } catch (error) {
        console.warn(`[${MODULE_ID}] No summary fields for pack ${id}:`, error);
      } finally {
        this.summaryInFlight.delete(id);
      }
    })();
    this.summaryInFlight.set(id, request);
    return request;
  }

  /** Build a search result from a pack index entry. */
  private toIndexResult(typedEntry: IndexEntry, pack: SearchPack): CompendiumSearchResult {
    return {
      id: typedEntry._id || '',
      name: typedEntry.name as string,
      type: typedEntry.type || 'unknown',
      ...(typedEntry.img ? { img: typedEntry.img } : {}),
      pack: pack.metadata.id,
      packLabel: pack.metadata.label,
      description: typedEntry.description || '',
      hasImage: !!typedEntry.img,
      summary: `${typedEntry.type} from ${pack.metadata.label}`,
      ...(pack.metadata.type === 'Item' ? { system: summarySystem(typedEntry.system) } : {}),
    };
  }

  /**
   * Translate creature filters into name keywords (CR tier + creature-type
   * synonyms) and test the entry against them. Used to narrow filtered Actor
   * searches that run through the basic index path.
   */
  private passesActorNameFilters(typedEntry: IndexEntry, filters: SearchFilters): boolean {
    const searchCriteria: { searchTerms?: string[] } = {};

    if (filters.challengeRating) {
      const crTerms: string[] = [];
      if (typeof filters.challengeRating === 'number') {
        if (filters.challengeRating >= 15) crTerms.push('ancient', 'legendary', 'elder', 'greater');
        else if (filters.challengeRating >= 10)
          crTerms.push('adult', 'warlord', 'champion', 'master');
        else if (filters.challengeRating >= 5) crTerms.push('captain', 'knight', 'priest', 'mage');
        else crTerms.push('guard', 'soldier', 'warrior', 'scout');
      }
      searchCriteria.searchTerms = crTerms;
    }

    if (filters.creatureType) {
      const typeTerms = [filters.creatureType];
      if (filters.creatureType.toLowerCase() === 'humanoid') {
        typeTerms.push('human', 'elf', 'dwarf', 'orc', 'goblin');
      }
      searchCriteria.searchTerms = [...(searchCriteria.searchTerms ?? []), ...typeTerms];
    }

    return this.matchesSearchCriteria(typedEntry, searchCriteria);
  }

  /** Result comparator: exact-name matches first, then relevance (when filtered), then alphabetical. */
  private compareSearchResults(
    a: CompendiumSearchResult,
    b: CompendiumSearchResult,
    filters: SearchFilters | undefined,
    query: string
  ): number {
    const q = query.toLowerCase();
    const aExact = a.name.toLowerCase() === q;
    const bExact = b.name.toLowerCase() === q;
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;

    if (filters) {
      const aScore = this.calculateRelevanceScore(a, filters, query);
      const bScore = this.calculateRelevanceScore(b, filters, query);
      if (aScore !== bScore) return bScore - aScore;
    }

    return a.name.localeCompare(b.name);
  }

  /** Only dnd5e 6 actor entries (npc, character) with a defined filter are worth filtering. */
  private shouldApplyFilters(entry: IndexEntry, filters: SearchFilters): boolean {
    if (entry.type !== 'npc' && entry.type !== 'character') {
      return false;
    }
    return Object.values(filters).some(value => value !== undefined);
  }

  /**
   * Heuristic relevance score for ranking filtered results: rewards creature-type
   * and CR matches, common creature names, and query-term hits in the name.
   */
  private calculateRelevanceScore(
    entry: CompendiumSearchResult,
    filters: SearchFilters,
    query: string
  ): number {
    let score = 0;
    const system = (entry.system ?? {}) as IndexedCreatureSystem;

    if (filters.creatureType) {
      const entryType = system.details?.type?.value || system.type?.value || '';
      if (entryType.toLowerCase() === filters.creatureType.toLowerCase()) {
        score += 20;
      }
    }

    if (filters.challengeRating !== undefined) {
      const entryCR = system.details?.cr || system.cr || 0;
      if (typeof filters.challengeRating === 'number') {
        if (entryCR === filters.challengeRating) score += 15;
      } else if (typeof filters.challengeRating === 'object') {
        const { min, max } = filters.challengeRating;
        if (min !== undefined && max !== undefined && entryCR >= min && entryCR <= max) {
          score += 10;
          const rangeMid = (min + max) / 2;
          score += Math.max(0, 5 - Math.abs(entryCR - rangeMid));
        }
      }
    }

    const commonNames = [
      'knight',
      'warrior',
      'guard',
      'soldier',
      'mage',
      'priest',
      'bandit',
      'orc',
      'goblin',
      'dragon',
    ];
    const lowerName = entry.name.toLowerCase();
    if (commonNames.some(name => lowerName.includes(name))) {
      score += 5;
    }

    for (const term of query.toLowerCase().split(' ')) {
      if (term.length > 2 && lowerName.includes(term)) {
        score += 3;
      }
    }

    return score;
  }

  /**
   * List creatures matching structured criteria. Uses the persistent enhanced
   * index for instant filtering when enabled; otherwise (and on any enhanced
   * failure) falls back to a keyword search via {@link searchCompendium}. Throws
   * {@link CreatureIndexBuildingError} when the index is not ready within
   * {@link INDEX_WAIT_MS}.
   */
  async listCreaturesByCriteria(
    criteria: CreatureCriteria
  ): Promise<{ creatures: CreatureHit[]; searchSummary: CreatureSearchSummary }> {
    const limit = criteria.limit || 500;

    if (!game.settings.get(MODULE_ID, 'enableEnhancedCreatureIndex')) {
      return this.fallbackBasicCreatureSearch(criteria, limit);
    }

    try {
      const enhancedCreatures = await this.enhancedIndexWithin(INDEX_WAIT_MS);

      const matches = enhancedCreatures
        .filter(creature => this.passesEnhancedCriteria(creature, criteria))
        .sort(byChallengeRatingThenName);

      const results = matches.slice(0, limit).map(creature => this.toEnhancedResult(creature));
      const searchSummary = this.buildEnhancedSummary(
        enhancedCreatures,
        results,
        matches.length,
        criteria
      );

      return { creatures: results, searchSummary };
    } catch (error) {
      if (error instanceof CreatureIndexBuildingError) throw error;
      console.error(`[${MODULE_ID}] Enhanced creature search failed:`, error);
      return this.fallbackBasicCreatureSearch(criteria, limit);
    }
  }

  /**
   * The enhanced index, or {@link CreatureIndexBuildingError} when it takes longer than `ms`
   * (a build is running). The build keeps going and is shared, so a later query gets it.
   */
  private async enhancedIndexWithin(ms: number): Promise<EnhancedCreatureIndex[]> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const building = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new CreatureIndexBuildingError()), ms);
    });
    try {
      return await Promise.race([this.persistentIndex.getEnhancedIndex(), building]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Map an enhanced (dnd5e) creature index entry to the result shape. */
  private toEnhancedResult(creature: EnhancedCreatureIndex): CreatureHit {
    const d = creature;
    return {
      id: d.id,
      name: d.name,
      type: d.type,
      pack: d.pack,
      packLabel: d.packLabel,
      description: d.description || '',
      hasImage: !!d.img,
      creatureType: d.creatureType,
      size: d.size,
      hitPoints: d.hitPoints,
      armorClass: d.armorClass,
      hasSpells: d.hasSpells,
      alignment: d.alignment,
      summary: `CR ${d.challengeRating} ${d.creatureType} from ${d.packLabel}`,
      challengeRating: d.challengeRating,
      hasLegendaryActions: d.hasLegendaryActions,
    };
  }

  /** Build the pack-distribution + metadata summary for an enhanced-index search. */
  private buildEnhancedSummary(
    enhancedCreatures: EnhancedCreatureIndex[],
    results: CreatureHit[],
    total: number,
    criteria: CreatureCriteria
  ): CreatureSearchSummary {
    const resultsByPack = new Map<string, number>();
    for (const creature of results) {
      resultsByPack.set(creature.packLabel, (resultsByPack.get(creature.packLabel) || 0) + 1);
    }

    const uniquePacks = Array.from(new Set(enhancedCreatures.map(c => c.pack)));
    const topPacks = uniquePacks.slice(0, 5).map(packId => {
      const sample = enhancedCreatures.find(c => c.pack === packId);
      return { id: packId, label: sample?.packLabel || 'Unknown Pack', priority: 100 };
    });

    return {
      packsSearched: uniquePacks.length,
      topPacks,
      totalCreaturesFound: total,
      resultsByPack: Object.fromEntries(resultsByPack),
      criteria,
      indexMetadata: {
        totalIndexedCreatures: enhancedCreatures.length,
        searchMethod: 'enhanced_persistent_index',
      },
    };
  }

  /** Dispatch enhanced-criteria matching (dnd5e is the only supported system). */
  private passesEnhancedCriteria(
    creature: EnhancedCreatureIndex,
    criteria: CreatureCriteria
  ): boolean {
    return this.passesDnD5eCriteria(creature, criteria);
  }

  /** Whether a dnd5e creature index entry satisfies every supplied criterion. */
  private passesDnD5eCriteria(
    creature: DnD5eCreatureIndex,
    criteria: CreatureCriteria & { alignment?: string }
  ): boolean {
    if (criteria.alignment && !alignmentMatches(creature.alignment, criteria.alignment)) {
      return false;
    }

    if (criteria.challengeRating !== undefined && criteria.challengeRating !== null) {
      if (typeof criteria.challengeRating === 'number') {
        if (creature.challengeRating !== criteria.challengeRating) return false;
      } else if (typeof criteria.challengeRating === 'object') {
        const { min, max } = criteria.challengeRating;
        if (min !== undefined && creature.challengeRating < min) return false;
        if (max !== undefined && creature.challengeRating > max) return false;
      }
    }

    if (
      criteria.creatureType &&
      creature.creatureType.toLowerCase() !== criteria.creatureType.toLowerCase()
    ) {
      return false;
    }

    // The index stores dnd5e's size key ('med'); callers may say 'medium' (found in M3).
    if (criteria.size && !sameDnd5eSize(creature.size, criteria.size)) {
      return false;
    }

    if (criteria.hasSpells !== undefined && creature.hasSpells !== criteria.hasSpells) {
      return false;
    }

    if (
      criteria.hasLegendaryActions !== undefined &&
      creature.hasLegendaryActions !== criteria.hasLegendaryActions
    ) {
      return false;
    }

    return true;
  }

  /**
   * Keyword-search fallback for {@link listCreaturesByCriteria} when the enhanced
   * index is unavailable: derives search terms from the criteria (creature type
   * + CR-tier name patterns) and runs a basic Actor search.
   */
  private async fallbackBasicCreatureSearch(
    criteria: CreatureCriteria,
    limit: number
  ): Promise<{ creatures: CreatureHit[]; searchSummary: CreatureSearchSummary }> {
    console.warn(`[${MODULE_ID}] Falling back to basic search due to enhanced index failure`);

    const searchTerms: string[] = [];

    if (criteria.creatureType) {
      searchTerms.push(criteria.creatureType);
    }

    if (criteria.challengeRating && typeof criteria.challengeRating === 'number') {
      if (criteria.challengeRating >= 15) searchTerms.push('ancient', 'legendary');
      else if (criteria.challengeRating >= 10) searchTerms.push('adult', 'champion');
      else if (criteria.challengeRating >= 5) searchTerms.push('captain', 'knight');
    }

    const searchQuery = searchTerms.join(' ') || 'monster';
    const basic = await this.basicNameSearch(searchQuery, 'Actor', undefined, limit);

    return {
      creatures: basic.results,
      searchSummary: {
        packsSearched: 0,
        topPacks: [],
        totalCreaturesFound: basic.total,
        resultsByPack: {},
        criteria,
        fallback: true,
        searchMethod: 'basic_fallback',
      },
    };
  }

  /** Name/description include+exclude matching over an index entry. */
  private matchesSearchCriteria(
    entry: IndexEntry,
    criteria: {
      searchTerms?: string[];
      excludeTerms?: string[];
      size?: string;
      hasSpells?: boolean;
      hasLegendaryActions?: boolean;
    }
  ): boolean {
    const searchText = `${(entry.name || '').toLowerCase()} ${(entry.description || '').toLowerCase()}`;

    if (criteria.searchTerms && criteria.searchTerms.length > 0) {
      const hasMatch = criteria.searchTerms.some(term => searchText.includes(term.toLowerCase()));
      if (!hasMatch) return false;
    }

    if (criteria.excludeTerms && criteria.excludeTerms.length > 0) {
      const hasExcluded = criteria.excludeTerms.some(term =>
        searchText.includes(term.toLowerCase())
      );
      if (hasExcluded) return false;
    }

    return true;
  }

  /**
   * Enhanced fast path for filtered Actor searches: the name terms and every filter are
   * applied to the whole index before the sort and the cut. Returns `null` to fall through
   * to the basic name search (index off, or it failed). While the index builds it throws
   * {@link CreatureIndexBuildingError}: the name heuristics would drop real matches.
   */
  private async tryEnhancedActorSearch(
    query: string,
    filters: SearchFilters
  ): Promise<CompendiumSearchPage | null> {
    if (!game.settings.get(MODULE_ID, 'enableEnhancedCreatureIndex')) return null;
    const searchTerms = searchTermsOf(query);
    const { spellcaster, ...rest } = filters;
    const criteria = {
      ...rest,
      ...(spellcaster !== undefined ? { hasSpells: spellcaster } : {}),
    };

    try {
      const exact = query.toLowerCase().trim();
      const matches = (await this.enhancedIndexWithin(INDEX_WAIT_MS))
        .filter(
          creature =>
            this.nameMatchesAllTerms(creature.name, searchTerms) &&
            this.passesEnhancedCriteria(creature, criteria)
        )
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase() === exact) - Number(a.name.toLowerCase() === exact) ||
            byChallengeRatingThenName(a, b)
        );

      return {
        total: matches.length,
        results: matches.slice(0, SEARCH_RESULT_CAP).map(creature => ({
          id: creature.id || creature.name,
          name: creature.name,
          type: creature.type || 'npc',
          pack: creature.pack,
          packLabel: creature.packLabel || creature.pack,
          description: creature.description || '',
          hasImage: !!creature.img,
          summary: `CR ${creature.challengeRating} ${creature.creatureType} from ${creature.packLabel}`,
          challengeRating: creature.challengeRating,
          creatureType: creature.creatureType,
          size: creature.size,
          hasLegendaryActions: creature.hasLegendaryActions,
        })),
      };
    } catch (error) {
      if (error instanceof CreatureIndexBuildingError) throw error;
      console.warn(`[${MODULE_ID}] Enhanced search failed, falling back to basic search:`, error);
      return null;
    }
  }

  /**
   * Hydrate a single compendium document with its sanitized system data, raw
   * object, and (for actors) embedded items and effects. Throws when the pack or
   * document can't be resolved.
   */
  async getCompendiumDocumentFull(
    packId: string,
    documentId: string
  ): Promise<CompendiumEntryFull> {
    const pack = game.packs.get(packId);
    if (!pack) {
      throw new Error(`Compendium pack ${packId} not found`);
    }

    // Compendium documents are untyped (`CompendiumCollection<any>`).
    const doc = (await pack.getDocument(documentId)) as CompendiumDocLike | null | undefined;
    if (!doc) {
      throw new Error(`Document ${documentId} not found in pack ${packId}`);
    }

    const fullEntry: CompendiumEntryFull = {
      id: doc.id || '',
      name: doc.name || '',
      type: doc.type || 'unknown',
      img: doc.img || undefined,
      pack: packId,
      packLabel: pack.metadata.label,
      system: shared.sanitizeData(doc.system || {}),
      fullData: shared.sanitizeData(doc.toObject()),
    };

    if (doc.items) {
      fullEntry.items = doc.items.map(item => ({
        id: item.id,
        name: item.name,
        type: item.type,
        img: item.img || undefined,
        system: shared.sanitizeData(item.system || {}),
      }));
    }

    if (doc.effects) {
      fullEntry.effects = doc.effects.map(effect => ({
        id: effect.id,
        name: effect.name || effect.label || 'Unknown Effect',
        // v14 removes `effect.icon`; `effectImg` (systems/core.ts) reads `img`
        // first and falls back to the legacy field for v13 documents.
        icon: effectImg(effect as ActiveEffect) ?? undefined,
        disabled: effect.disabled || false,
        duration: shared.sanitizeData(effect.duration || {}),
      }));
    }

    return fullEntry;
  }
}

/** The lower-cased words of a search query; all of them must be in a name. */
function searchTermsOf(query: string): string[] {
  const terms = query
    .toLowerCase()
    .trim()
    .split(' ')
    .filter(term => term.length > 0);
  if (terms.length === 0) {
    throw new Error('Search query must contain valid search terms');
  }
  return terms;
}

/** True when at least one creature filter is set (`false` counts: it is a filter too). */
function hasCreatureFilters(filters: SearchFilters | undefined): filters is SearchFilters {
  return (
    !!filters &&
    Object.values(filters).some(value => value !== undefined && value !== null && value !== '')
  );
}

/**
 * Every word of the wanted alignment is a word of the creature's ("evil" matches "neutral
 * evil"). "neutral" alone means the neutral alignment, not every alignment with that word.
 */
function alignmentMatches(actual: string, wanted: string): boolean {
  const words = (value: string): string[] =>
    value
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(word => word.length > 0 && word !== 'typically' && word !== 'true');
  const has = words(actual);
  const want = words(wanted);
  if (want.length === 1 && want[0] === 'neutral') return has.join(' ') === 'neutral';
  return want.every(word => has.includes(word));
}

/** Creature list order: lowest CR first, then name. */
function byChallengeRatingThenName(a: EnhancedCreatureIndex, b: EnhancedCreatureIndex): number {
  return a.challengeRating !== b.challengeRating
    ? a.challengeRating - b.challengeRating
    : a.name.localeCompare(b.name);
}

/** True when `work` settles within `ms`; false when the budget ran out first. */
async function withinBudget(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([work.then(() => true), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** `items.map(fn)` with at most `limit` calls running at once; results keep the input order. */
async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** The {@link ITEM_SUMMARY_FIELDS} of an Item index entry's `system` (no source or identifier). */
function summarySystem(system: unknown): Record<string, unknown> {
  const sys =
    system !== null && typeof system === 'object' ? (system as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const key of ['level', 'school', 'damage', 'type', 'armor', 'rarity', 'rarities', 'price']) {
    if (sys[key] !== undefined && sys[key] !== null) out[key] = sys[key];
  }
  return out;
}
