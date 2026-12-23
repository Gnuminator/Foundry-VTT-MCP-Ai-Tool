import { MODULE_ID, ERROR_MESSAGES } from '../constants.js';
import { requireWriteOperations } from '../write-gate.js';
import * as shared from './shared.js';
import { currentLevelId } from '../systems/core.js';
import type {
  ActorCreationResult,
  CreatedActorInfo,
  SceneTokenPlacement,
  TokenPlacementResult,
} from './types.js';
import { viewedScene } from '../viewed-scene.js';
import { layoutTokens } from './token-layout.js';

/** Actor folder that all AI-created creatures are filed under. */
const CREATURES_FOLDER = 'Foundry MCP Creatures';

/**
 * Refuse a request for more actors than the hidden `maxActorsPerRequest` world
 * setting allows (default 10). Same text the old permission layer gave.
 */
function assertActorQuantity(quantity: number): void {
  if (quantity > 1) {
    const maxActors = game.settings.get(MODULE_ID, 'maxActorsPerRequest') as number;
    if (quantity > maxActors) {
      throw new Error(
        `${ERROR_MESSAGES.ACCESS_DENIED}: Quantity ${quantity} exceeds maximum allowed ${maxActors}`
      );
    }
  }
}

/**
 * Actor-creation domain, spawning actors from a compendium document (explicit
 * pack/item id), authoring embedded items onto an existing actor, and dropping
 * actor prototype tokens onto the scene.
 */
export class ActorCreationDataAccess {
  // ---- public API ----------------------------------------------------------

  /**
   * Create actors from a specific compendium document (explicit pack + item id),
   * copying its system/items/effects/prototype-token. No compendium search -
   * the caller already knows exactly which document to clone. No rollback
   * ledger; per-actor failures are reported non-fatally and each created actor
   * is a change-journal record the GM can undo.
   */
  async createActorFromCompendiumEntry(request: {
    packId: string;
    itemId: string;
    customNames: string[];
    quantity?: number;
    addToScene?: boolean;
    placement?: {
      type: 'random' | 'grid' | 'center' | 'coordinates';
      coordinates?: { x: number; y: number }[];
    };
  }): Promise<ActorCreationResult> {
    shared.validateFoundryState();

    // P-036: it creates at most one actor per name.
    requireWriteOperations();
    assertActorQuantity(
      Math.min(request.quantity ?? 1, Math.max(request.customNames?.length ?? 0, 1))
    );

    try {
      const { packId, itemId, customNames, quantity = 1, addToScene = false, placement } = request;

      if (!packId || !itemId) {
        throw new Error('Both packId and itemId are required');
      }

      const pack = game.packs.get(packId);
      if (!pack) {
        throw new Error(`Compendium pack "${packId}" not found`);
      }

      const sourceDocument = (await pack.getDocument(itemId)) as Actor | null | undefined;
      if (!sourceDocument) {
        throw new Error(`Document "${itemId}" not found in pack "${packId}"`);
      }
      if (sourceDocument.documentName !== 'Actor') {
        throw new Error(
          `Document "${itemId}" is not an Actor (documentName: ${sourceDocument.documentName}, type: ${sourceDocument.type})`
        );
      }

      const validActorTypes = ['character', 'npc'];
      if (!validActorTypes.includes(sourceDocument.type)) {
        throw new Error(
          `Document "${itemId}" has unsupported actor type: ${sourceDocument.type}. Supported types: ${validActorTypes.join(', ')}`
        );
      }

      const sourceActor = sourceDocument;

      // Default to one "<name> Copy"; otherwise cap quantity at the names given.
      const names = customNames.length > 0 ? customNames : [`${sourceActor.name} Copy`];
      const finalQuantity = Math.min(quantity, names.length);

      const createdActors: Array<
        Pick<CreatedActorInfo, 'id' | 'name' | 'originalName' | 'sourcePackLabel'>
      > = [];
      const errors: string[] = [];

      for (let i = 0; i < finalQuantity; i++) {
        try {
          const customName = names[i] || `${sourceActor.name} ${i + 1}`;
          const sourceData: Record<string, unknown> = sourceActor.toObject();

          const actorData = {
            name: customName,
            type: sourceData.type,
            img: sourceData.img,
            system: sourceData.system || sourceData.data || {},
            items: sourceData.items || [],
            effects: sourceData.effects || [],
            folder: null as string | null, // Don't inherit the source folder.
            prototypeToken: sourceData.prototypeToken,
          };

          this.prepareTokenCopy(actorData.prototypeToken, customName);

          const folderId = await this.creaturesFolderId();
          if (folderId) {
            actorData.folder = folderId;
          }

          const newActor = await Actor.create(actorData);
          if (!newActor) {
            throw new Error(`Failed to create actor "${customName}"`);
          }

          createdActors.push({
            id: newActor.id,
            name: newActor.name,
            originalName: sourceActor.name,
            sourcePackLabel: pack.metadata.label,
          });
        } catch (error) {
          const errorMsg = `Failed to create actor ${i + 1}: ${this.errorMessage(error)}`;
          errors.push(errorMsg);
          console.error(`[${MODULE_ID}] ${errorMsg}`, error);
        }
      }

      let tokensPlaced = 0;
      if (addToScene && createdActors.length > 0) {
        try {
          const sceneResult = await this.addActorsToScene({
            actorIds: createdActors.map(a => a.id),
            placement: placement?.type || 'grid',
            hidden: false,
            ...(placement?.coordinates && { coordinates: placement.coordinates }),
          });
          tokensPlaced = sceneResult.success ? sceneResult.tokensCreated : 0;
        } catch (error) {
          errors.push(`Failed to add actors to scene: ${this.errorMessage(error)}`);
        }
      }

      const result: ActorCreationResult = {
        success: createdActors.length > 0,
        totalCreated: createdActors.length,
        totalRequested: finalQuantity,
        // The compendium-entry path has never reported `type` or `sourcePackId`; the cast keeps that.
        actors: createdActors as CreatedActorInfo[],
        tokensPlaced,
        errors: errors.length > 0 ? errors : undefined,
      };

      return result;
    } catch (error) {
      console.error(`[${MODULE_ID}] Failed to create actor from compendium entry`, error);
      throw error;
    }
  }

  /**
   * Add one or more freshly-authored Item documents to an existing Actor.
   *
   * Unlike `createActorFromCompendiumEntry`, the items here are built from
   * caller-supplied data, no compendium lookup. This is how planner-authored
   * content (talents, actions, powers, custom gear) is pushed onto a sheet.
   *
   * Validation is intentionally light: name + type are required, and the type is
   * checked against the active system's declared Item document types when those
   * are available. Everything else (schema validation, sub-field defaults) is
   * left to Foundry's DataModel layer.
   */
  async addActorItems(params: {
    actorIdentifier: string;
    items: Array<{
      name: string;
      type: string;
      img?: string;
      system?: Record<string, unknown>;
    }>;
  }): Promise<{
    actorId: string;
    actorName: string;
    created: Array<{ id: string; name: string; type: string }>;
  }> {
    shared.validateFoundryState();

    // P-036: adding items changes the actor, like creating one.
    requireWriteOperations();

    const { actorIdentifier, items } = params;

    if (!actorIdentifier) {
      throw new Error('actorIdentifier is required');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('items array is required and must contain at least one entry');
    }

    const actor = shared.findActorByIdentifier(actorIdentifier);
    if (!actor) {
      throw new Error(`Actor not found: ${actorIdentifier}`);
    }

    // The active system's declared Item types, for a useful pre-flight error.
    const itemDocTypes: unknown = game.system?.documentTypes?.Item;
    const validTypes: string[] | null =
      itemDocTypes && typeof itemDocTypes === 'object' ? Object.keys(itemDocTypes) : null;

    const payload = items.map((it, idx) => this.buildItemPayload(it, idx, validTypes));

    const created = (await actor.createEmbeddedDocuments('Item', payload)) as Item[];

    const result = {
      actorId: actor.id,
      actorName: actor.name,
      created: (created || []).map(doc => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
      })),
    };

    return result;
  }

  /**
   * Add actors to the current scene as tokens. Each actor's prototype token is
   * cloned, positioned per the placement strategy, and created on the scene.
   * Per-actor failures (unknown id, bad prototype) are recorded and skipped.
   */
  async addActorsToScene(placement: SceneTokenPlacement): Promise<TokenPlacementResult> {
    shared.validateFoundryState();

    requireWriteOperations();

    const scene = viewedScene(game.scenes);
    if (!scene) {
      throw new Error('No active scene found');
    }

    // v14 Scene Levels: a Token's `level` field is required + non-nullable and
    // defaults to the scene's *initial* level when omitted, not necessarily the
    // level the GM is currently viewing, so a token dropped while looking at a
    // different level would silently land on the wrong one. `currentLevelId`
    // returns `undefined` on a v13 scene (no `levels`), which is a no-op spread
    // below (matches dnd5e 6's own token-placement code, which also sets it
    // explicitly). verified: common/documents/token.mjs:180 (`level: new
    // DocumentIdField({required: true, nullable: false, ...})`), :234
    // (`data.level ??= this.parent?.initialLevel?.id`, the fallback this avoids).
    const level = currentLevelId(scene);

    const prepared: { actorId: string; tokenDoc: Record<string, unknown> }[] = [];
    const errors: string[] = [];

    for (const actorId of placement.actorIds) {
      try {
        const actor = game.actors.get(actorId);
        if (!actor) {
          errors.push(`Actor ${actorId} not found`);
          continue;
        }

        const tokenDoc: Record<string, unknown> = actor.prototypeToken.toObject();
        this.prepareTokenCopy(tokenDoc);
        prepared.push({ actorId, tokenDoc });
      } catch (error) {
        errors.push(`Failed to prepare token for actor ${actorId}: ${this.errorMessage(error)}`);
      }
    }

    const positions = this.tokenPositions(
      placement,
      scene,
      level,
      prepared.map(p => p.tokenDoc)
    );
    const tokenData: Record<string, unknown>[] = prepared.map(({ actorId, tokenDoc }, index) => ({
      ...tokenDoc,
      ...positions[index],
      ...(level !== undefined ? { level } : {}),
      actorId,
      hidden: placement.hidden,
    }));

    const createdTokens = await scene.createEmbeddedDocuments('Token', tokenData);

    const result: TokenPlacementResult = {
      success: createdTokens.length > 0,
      tokensCreated: createdTokens.length,
      tokenIds: createdTokens.map(token => token.id),
      ...(errors.length > 0 ? { errors } : {}),
    };

    return result;
  }

  // ---- private helpers ------------------------------------------------------

  /** Extract a human-readable message from an unknown thrown value. */
  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error';
  }

  /** Resolve, find-or-create, the shared "Foundry MCP Creatures" Actor folder. */
  private async creaturesFolderId(): Promise<string | null> {
    return shared.getOrCreateFolder(CREATURES_FOLDER, 'Actor');
  }

  /** Null out a token / prototype-token texture src that is still a remote http(s) URL. */
  /**
   * Prepare a copied token: drop a remote (http) texture, and give it the
   * copy's own name (a renamed actor otherwise kept the source's token name,
   * e.g. three "Wolf" tokens for "Grey Wolf" and "Pack Leader").
   */
  private prepareTokenCopy(holder: unknown, name?: string): void {
    if (!holder || typeof holder !== 'object') return;
    const token = holder as { name?: unknown; texture?: { src?: unknown } | null };
    if (typeof token.texture?.src === 'string' && token.texture.src.startsWith('http')) {
      token.texture.src = null;
    }
    if (name !== undefined) token.name = name;
  }

  /** Validate + shape one caller-supplied item into a Foundry create payload. */
  private buildItemPayload(
    it: { name: string; type: string; img?: string; system?: Record<string, unknown> },
    idx: number,
    validTypes: string[] | null
  ): Record<string, unknown> {
    if (!it || typeof it.name !== 'string' || it.name.trim().length === 0) {
      throw new Error(`items[${idx}]: "name" is required and must be a non-empty string`);
    }
    if (typeof it.type !== 'string' || it.type.trim().length === 0) {
      throw new Error(`items[${idx}] ("${it.name}"): "type" is required`);
    }
    if (validTypes && !validTypes.includes(it.type)) {
      throw new Error(
        `items[${idx}] ("${it.name}"): unknown type "${it.type}" for system "${game.system?.id}". ` +
          `Valid Item types: ${validTypes.join(', ')}`
      );
    }

    const doc: Record<string, unknown> = { name: it.name, type: it.type };
    if (it.img) doc.img = it.img;
    if (it.system && typeof it.system === 'object') doc.system = it.system;
    return doc;
  }

  /**
   * Pixel positions for the new tokens (see `token-layout.ts`): inside the map, clear of each other
   * and of the tokens already on the same level.
   */
  private tokenPositions(
    placement: SceneTokenPlacement,
    scene: Scene,
    level: string | undefined,
    tokenDocs: Record<string, unknown>[]
  ): { x: number; y: number }[] {
    const view = scene as unknown as SceneLayoutView;
    const gridSize = view.grid?.size || 100;
    const rect = view.dimensions?.sceneRect;
    const squares = (value: unknown): number =>
      typeof value === 'number' && value > 0 ? value : 1;
    const existing = view.tokens?.contents ?? [];

    return layoutTokens({
      layout: placement.placement,
      map: {
        x: rect?.x ?? 0,
        y: rect?.y ?? 0,
        width: rect?.width ?? view.width,
        height: rect?.height ?? view.height,
      },
      gridSize,
      sizes: tokenDocs.map(doc => ({ width: squares(doc.width), height: squares(doc.height) })),
      taken: existing
        .filter(token => level === undefined || !token.level || token.level === level)
        .map(token => ({
          x: token.x ?? 0,
          y: token.y ?? 0,
          width: squares(token.width) * gridSize,
          height: squares(token.height) * gridSize,
        })),
      ...(placement.coordinates && { coordinates: placement.coordinates }),
    });
  }
}

/** The parts of a Scene document the token layout reads. */
interface SceneLayoutView {
  width: number;
  height: number;
  grid?: { size?: number };
  dimensions?: { sceneRect?: { x?: number; y?: number; width?: number; height?: number } };
  tokens?: {
    contents?: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      level?: string | null;
    }[];
  };
}
