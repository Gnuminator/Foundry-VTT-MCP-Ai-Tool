/**
 * The click classifier of `usage-clicks.ts`: element paths as plain data in, fixed
 * names out. The paths mirror Foundry 14 and dnd5e 6 markup.
 */
import { describe, expect, it } from 'vitest';
import { CLICK_NAMES } from './usage-click-names.js';
import {
  classifyClick,
  isCountedUser,
  keyName,
  matchKeybinding,
  slug,
  type ElementInfo,
  type PressedKey,
} from './usage-clicks.js';
import { MODULE_ID } from './constants.js';
import { TABLE_VIEWER_FLAG } from './table-viewer-user.js';

const KNOWN = new Set<string>(CLICK_NAMES);
const ctx = { moduleIds: ['dice-so-nice', MODULE_ID] };

function el(
  tag: string,
  opts: { id?: string; cls?: string; attrs?: Record<string, string> } = {}
): ElementInfo {
  return {
    tag,
    id: opts.id ?? '',
    classes: (opts.cls ?? '').split(' ').filter(Boolean),
    attrs: opts.attrs ?? {},
  };
}

const button = (action: string, extra: Record<string, string> = {}): ElementInfo =>
  el('button', { attrs: { 'data-action': action, ...extra } });

const sheetRoot = el('div', { cls: 'application sheet actor dnd5e2 character' });
const click = (...path: ElementInfo[]): string | null => classifyClick(path, ctx);

describe('classifyClick', () => {
  it('counts nothing for plain space and an empty path', () => {
    expect(click()).toBeNull();
    expect(click(el('div'), sheetRoot)).toBeNull();
  });

  it('names the hotbar, sidebar, scene controls and navigation', () => {
    expect(click(el('li', { cls: 'slot' }), el('aside', { id: 'hotbar' }))).toBe(
      'module.core.hotbar.slot'
    );
    expect(click(button('tab', { 'data-tab': 'actors' }), el('nav', { id: 'sidebar-tabs' }))).toBe(
      'module.core.sidebar.actors'
    );
    expect(
      click(button('tool', { 'data-tool': 'ruler' }), el('aside', { id: 'scene-controls' }))
    ).toBe('module.core.tool.ruler');
    expect(click(button('viewScene'), el('nav', { id: 'scene-navigation' }))).toBe(
      'module.core.navigation.scene'
    );
  });

  it('names sheet tabs, skills, saves, checks and item use by section', () => {
    expect(click(button('tab', { 'data-tab': 'inventory' }), sheetRoot)).toBe(
      'module.sheet.tab.inventory'
    );
    expect(
      click(
        el('a', { attrs: { 'data-action': 'roll', 'data-type': 'skill' } }),
        el('li', { attrs: { 'data-key': 'ath' } }),
        sheetRoot
      )
    ).toBe('module.sheet.skill.ath');
    const ability = el('li', { attrs: { 'data-ability': 'str' } });
    const rollAbility = { 'data-action': 'roll', 'data-type': 'ability' };
    expect(click(el('a', { cls: 'saving-throw', attrs: rollAbility }), ability, sheetRoot)).toBe(
      'module.sheet.save.str'
    );
    expect(click(el('a', { attrs: rollAbility }), ability, sheetRoot)).toBe(
      'module.sheet.check.str'
    );
    expect(
      click(button('use'), el('section', { attrs: { 'data-tab': 'inventory' } }), sheetRoot)
    ).toBe('module.sheet.use.inventory');
    expect(click(button('use'), el('li', { attrs: { 'data-favorite-id': 'x' } }), sheetRoot)).toBe(
      'module.sheet.use.favorite'
    );
  });

  it('counts a journal styled as a dnd5e sheet as a journal', () => {
    const journal = el('div', { cls: 'application sheet journal-sheet journal-entry dnd5e2' });
    expect(
      click(el('div', { attrs: { 'data-action': 'goToHeading', 'data-page-id': 'p' } }), journal)
    ).toBe('module.core.journal.page');
    expect(click(button('toggleSidebar'), journal)).toBe('module.core.journal.other');
  });

  it('names dialogs, roll dialogs, chat cards, the token HUD and the combat tracker', () => {
    expect(click(button('yes'), el('dialog', { cls: 'application dialog' }))).toBe(
      'module.core.dialog.yes'
    );
    expect(click(button('advantage'), el('div', { cls: 'application roll-configuration' }))).toBe(
      'module.sheet.roll-dialog.advantage'
    );
    expect(click(button('rollDamage'), el('li', { cls: 'chat-message' }))).toBe(
      'module.chat.card.roll-damage'
    );
    expect(click(button('combat'), el('div', { id: 'token-hud' }))).toBe(
      'module.core.token-hud.combat'
    );
    expect(
      click(
        button('nextTurn'),
        el('section', { cls: 'sidebar-tab', attrs: { 'data-tab': 'combat' } })
      )
    ).toBe('module.core.combat.next-turn');
  });

  it('never puts a typed or odd value into a name', () => {
    const path = [button('tab', { 'data-tab': 'Count Strahd!' }), sheetRoot];
    expect(click(...path)).toBe('module.sheet.tab.other');
    expect(click(button('Some Secret Name'), el('div', { cls: 'application' }))).toBe(
      'module.core.window.other'
    );
  });

  it("names a module's window by the module id only", () => {
    expect(click(button('x'), el('div', { id: 'dice-so-nice-config', cls: 'application' }))).toBe(
      'module.ext.dice-so-nice.click'
    );
  });

  it("counts the AI Tool's own fmb- windows as the module", () => {
    expect(
      click(button('x'), el('div', { id: 'fmb-live-window', cls: 'application fmb-ai-window' }))
    ).toBe(`module.ext.${MODULE_ID}.click`);
  });

  it('gives only listed names apart from module windows', () => {
    const names = [
      click(button('nonsense'), sheetRoot),
      click(button('nonsense'), el('div', { id: 'token-hud' })),
      click(button('nonsense'), el('div', { id: 'hotbar' })),
      click(button('nonsense'), el('div', { cls: 'application' })),
    ];
    for (const name of names) expect(KNOWN.has(name!)).toBe(true);
  });
});

describe('slug', () => {
  it('turns code identifiers into kebab case and drops anything else', () => {
    expect(slug('rollDamage')).toBe('roll-damage');
    expect(slug('execute_macro')).toBe('execute-macro');
    expect(slug('Ireena Kolyana')).toBe('');
    expect(slug(undefined)).toBe('');
  });
});

describe('keybindings', () => {
  const bindings: Array<[string, Array<{ key: string; modifiers?: string[] }>]> = [
    ['core.executeMacro3', [{ key: 'Digit3' }]],
    ['core.undo', [{ key: 'KeyZ', modifiers: ['Control'] }]],
    ['dice-so-nice.toggle', [{ key: 'KeyD' }]],
  ];
  const press = (
    code: string,
    mods: Partial<Record<'ctrl' | 'shift', boolean>> = {}
  ): PressedKey => ({
    code,
    ctrlKey: !!mods.ctrl,
    shiftKey: !!mods.shift,
    altKey: false,
    metaKey: false,
  });

  it('matches the exact modifiers and skips bare modifier keys', () => {
    expect(matchKeybinding(press('Digit3'), bindings)).toEqual(['core', 'executeMacro3']);
    expect(matchKeybinding(press('KeyZ', { ctrl: true }), bindings)).toEqual(['core', 'undo']);
    expect(matchKeybinding(press('KeyZ'), bindings)).toBeNull();
    expect(matchKeybinding(press('ShiftLeft', { shift: true }), bindings)).toBeNull();
  });

  it('names an action, an active module key and an unknown one', () => {
    expect(keyName('core', 'executeMacro3', ctx.moduleIds)).toBe('module.key.core.execute-macro');
    expect(keyName('dice-so-nice', 'toggle', ctx.moduleIds)).toBe('module.ext.dice-so-nice.key');
    expect(keyName('gone', 'toggle', ctx.moduleIds)).toBe('module.key.other');
  });
});

describe('isCountedUser', () => {
  const tv = { name: 'Table', flags: { [MODULE_ID]: { [TABLE_VIEWER_FLAG]: true } } };

  it('counts people, not the TV or the automated Assistant GM', () => {
    expect(isCountedUser({ name: 'Ask', isGM: false }, false)).toBe(true);
    expect(isCountedUser({ name: 'Danni', isGM: true }, false)).toBe(true);
    expect(isCountedUser({ name: 'Assistant GM', isGM: true }, false)).toBe(false);
    expect(isCountedUser({ name: 'Danni', isGM: true }, true)).toBe(false);
    expect(isCountedUser({ name: 'Ask', isGM: false }, true)).toBe(true);
    expect(isCountedUser(tv, false)).toBe(false);
    expect(isCountedUser(null, false)).toBe(false);
  });
});
