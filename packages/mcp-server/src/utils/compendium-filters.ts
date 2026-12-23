/**
 * Compendium Search Filter Schemas
 *
 * Defines the D&D 5e creature/actor search-filter schema used by the compendium
 * tools. This build targets D&D 5e only.
 */

import { z } from 'zod';
import type { GameSystem } from './system-detection.js';

/**
 * Common creature sizes
 */
const CreatureSizes = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const;
export type CreatureSize = (typeof CreatureSizes)[number];

/**
 * Every size spelling a filter accepts: the words above plus dnd5e's own keys
 * (`CONFIG.DND5E.actorSizes`: sm, med, lg, grg), which is what the creature
 * index stores. The module compares both spellings as the same size.
 */
export const CreatureSizeInputs = [...CreatureSizes, 'sm', 'med', 'lg', 'grg'] as const;
export type CreatureSizeInput = (typeof CreatureSizeInputs)[number];

/**
 * A challenge rating written as text: "5", "0.25" or a fraction such as "1/4"
 * (`parseFloat` would read that as 1). NaN when it is none of these.
 */
function parseChallengeRating(value: string): number {
  const text = value.trim();
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
  const cr = fraction ? Number(fraction[1]) / Number(fraction[2]) : Number(text || NaN);
  return Number.isFinite(cr) ? cr : NaN;
}

/** One CR, as a number or as text. */
const ChallengeRatingValue = z.union([
  z.number(),
  z
    .string()
    .refine(val => !Number.isNaN(parseChallengeRating(val)), {
      message: 'Challenge rating must be a number or a fraction such as "1/4"',
    })
    .transform(parseChallengeRating),
]);

/** A CR range; at least one side is wanted by the callers that fill in the other. */
const ChallengeRatingRange = z.object({
  min: ChallengeRatingValue.optional(),
  max: ChallengeRatingValue.optional(),
});

/** An exact CR or a range, each value a number or text. */
const ChallengeRatingSchema = z.union([ChallengeRatingValue, ChallengeRatingRange]);

/**
 * The `challengeRating` of the creature list: an exact CR or a range (the range may also
 * come as a JSON string). A missing side of a range is filled with 0 or 30.
 */
export const CreatureListChallengeRatingSchema = z.union([
  ChallengeRatingValue,
  z
    .union([
      ChallengeRatingRange,
      z
        .string()
        .transform((val, ctx): unknown => {
          try {
            return JSON.parse(val);
          } catch {
            ctx.addIssue({ code: 'custom', message: 'Challenge rating range is not valid JSON' });
            return z.NEVER;
          }
        })
        .pipe(
          ChallengeRatingRange.refine(range => range.min !== undefined || range.max !== undefined, {
            message: 'Challenge rating range needs min or max',
          })
        ),
    ])
    .transform(range => ({ min: range.min ?? 0, max: range.max ?? 30 })),
]);

/**
 * D&D 5e creature/actor filter schema, used as the optional `filters` input on
 * the compendium search tool.
 */
export const GenericFiltersSchema = z.object({
  challengeRating: ChallengeRatingSchema.optional(),
  creatureType: z.string().optional(),
  size: z.enum(CreatureSizeInputs).optional(),
  alignment: z.string().optional(),
  hasLegendaryActions: z.boolean().optional(),
  spellcaster: z.boolean().optional(),
});

export type GenericFilters = z.infer<typeof GenericFiltersSchema>;

/**
 * Build a human-readable filter description for tool responses.
 *
 * Only D&D 5e filters are described; any non-dnd5e system yields 'no filters'
 * (this build supports D&D 5e only).
 */
export function describeFilters(filters: GenericFilters, system: GameSystem): string {
  const parts: string[] = [];

  if (system === 'dnd5e') {
    if (filters.challengeRating !== undefined) {
      if (typeof filters.challengeRating === 'number') {
        parts.push(`CR ${filters.challengeRating}`);
      } else {
        const min = filters.challengeRating.min ?? 0;
        const max = filters.challengeRating.max ?? 30;
        parts.push(`CR ${min}-${max}`);
      }
    }

    if (filters.creatureType) parts.push(filters.creatureType);
    if (filters.size) parts.push(filters.size);
    if (filters.alignment) parts.push(filters.alignment);
    if (filters.hasLegendaryActions !== undefined) {
      parts.push(filters.hasLegendaryActions ? 'legendary' : 'not legendary');
    }
    if (filters.spellcaster !== undefined) {
      parts.push(filters.spellcaster ? 'spellcaster' : 'not a spellcaster');
    }
  }

  return parts.length > 0 ? parts.join(', ') : 'no filters';
}
