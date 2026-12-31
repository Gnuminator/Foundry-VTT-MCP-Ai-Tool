/**
 * The GM-only "AI Tool" group in Foundry's scene controls (the left toolbar).
 *
 * The group is layer-less: it has no canvas layer, so clicking it changes only
 * which tools the toolbar lists. The canvas keeps the layer that was active, and
 * clicking any core group takes the toolbar back. Its tools are plain buttons
 * (`button: true`): a click runs `onChange` at once and nothing becomes the
 * active tool. "Changes", "Handouts" and "Tarokka" are the buttons; a later one is one more
 * entry in {@link AI_TOOL_BUTTONS}.
 */
import { toGmMessage } from './gm-message.js';
import { openAiChangesWindow } from './ai-changes-window.js';
import { openBringPartyHere } from './bring-party-tool.js';
import { openCombatWindow } from './combat-window.js';
import { MODULE_ID } from './constants.js';
import { FIGHT_HERE_ICON, FIGHT_HERE_TITLE, openFightHereWindow } from './fight-here-window.js';
import { gmWindowsEnabled } from './gm-windows.js';
import { openHandoutsWindow } from './handouts-window.js';
import { liveWindowEnabled, toggleLiveWindow } from './live-window.js';
import { openLootWindow } from './loot-window.js';
import { startNotice } from './notice-window.js';
import { openPartyWindow } from './party-window.js';
import { toggleRunMode } from './run-mode.js';
import { openSceneWindow } from './scene-window.js';
import { openSessionWindow } from './session-window.js';
import { openTarokkaTableWindow } from './tarokka-table-window.js';
import { openTarokkaWindow } from './tarokka-window.js';

/** One button of the group. */
export interface AiToolButton {
  name: string;
  title: string;
  icon: string;
  open: () => void | Promise<unknown>;
  /** A button of the GM windows (I-134): added only while the world switch is on. */
  gmWindow?: boolean;
  /** The live window button (live screen B): added only while its own world switch is on. */
  liveWindow?: boolean;
}

/** The group's buttons, in toolbar order. */
export const AI_TOOL_BUTTONS: readonly AiToolButton[] = [
  {
    name: 'aiChanges',
    title: 'Changes',
    icon: 'fa-solid fa-clock-rotate-left',
    open: () => openAiChangesWindow(),
  },
  {
    name: 'handouts',
    title: 'Handouts',
    icon: 'fa-solid fa-scroll',
    open: () => openHandoutsWindow(),
  },
  {
    name: 'tarokka',
    title: 'Tarokka',
    icon: 'fa-solid fa-cards',
    open: () => openTarokkaWindow(),
  },
  {
    name: 'tarokkaTable',
    title: 'Tarokka table',
    icon: 'fa-solid fa-table-cells-large',
    open: () => openTarokkaTableWindow(),
  },
  {
    name: 'notice',
    title: 'Notice',
    icon: 'fa-solid fa-eye',
    open: () => startNotice(),
    gmWindow: true,
  },
  {
    name: 'combat',
    title: 'Combat',
    icon: 'fa-solid fa-swords',
    open: () => openCombatWindow(),
    gmWindow: true,
  },
  {
    name: 'fightHere',
    title: FIGHT_HERE_TITLE,
    icon: FIGHT_HERE_ICON,
    open: () => openFightHereWindow(),
    gmWindow: true,
  },
  {
    name: 'party',
    title: 'Party',
    icon: 'fa-solid fa-users',
    open: () => openPartyWindow(),
    gmWindow: true,
  },
  {
    name: 'session',
    title: 'Session',
    icon: 'fa-solid fa-flag',
    open: () => openSessionWindow(),
    gmWindow: true,
  },
  {
    name: 'scene',
    title: 'Scene',
    icon: 'fa-solid fa-image',
    open: () => openSceneWindow(),
    gmWindow: true,
  },
  {
    name: 'loot',
    title: 'Loot',
    icon: 'fa-solid fa-coins',
    open: () => openLootWindow(),
    gmWindow: true,
  },
  {
    name: 'bringParty',
    title: 'Bring the party here',
    icon: 'fa-solid fa-people-arrows',
    open: () => openBringPartyHere(),
  },
  {
    name: 'runMode',
    title: 'Run / Prep mode',
    icon: 'fa-solid fa-eye-slash',
    open: () => toggleRunMode(),
  },
  {
    name: 'live',
    title: 'Live',
    icon: 'fa-solid fa-bolt',
    open: () => toggleLiveWindow(),
    liveWindow: true,
  },
];

/** The group's key in the controls record; after the core groups, which use orders 1 to 10. */
export const AI_TOOL_CONTROL = 'aiTool';
const AI_TOOL_ORDER = 100;

/**
 * Add the "AI Tool" group to Foundry's `controls` record (the argument of the
 * `getSceneControlButtons` hook). Nothing is added for a player.
 */
export function addAiToolControls(
  controls: Record<string, unknown>,
  buttons: readonly AiToolButton[] = AI_TOOL_BUTTONS
): void {
  if (!game.user?.isGM) return;
  const tools: Record<string, unknown> = {};
  const windowsOn = gmWindowsEnabled();
  const liveOn = liveWindowEnabled();
  buttons
    .filter(button => (!button.gmWindow || windowsOn) && (!button.liveWindow || liveOn))
    .forEach((button, index) => {
      tools[button.name] = {
        name: button.name,
        title: button.title,
        icon: button.icon,
        order: index + 1,
        button: true,
        visible: true,
        onChange: (): void => {
          void Promise.resolve(button.open()).catch((error: unknown) => {
            console.error(`[${MODULE_ID}] Could not open "${button.title}":`, error);
            ui.notifications.error(toGmMessage(`open "${button.title}"`, error));
          });
        },
      };
    });
  controls[AI_TOOL_CONTROL] = {
    name: AI_TOOL_CONTROL,
    title: 'AI Tool',
    icon: 'fa-solid fa-wand-sparkles',
    order: AI_TOOL_ORDER,
    visible: true,
    tools,
  };
}

/** Hook the group into the scene controls (every client; only GMs get it). */
export function registerAiToolControls(): void {
  Hooks.on('getSceneControlButtons', (controls: Record<string, unknown>) => {
    try {
      addAiToolControls(controls);
    } catch (error) {
      console.error(`[${MODULE_ID}] Could not add the AI Tool controls:`, error);
    }
  });
}
