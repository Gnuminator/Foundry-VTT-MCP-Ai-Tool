import { describe, expect, it } from 'vitest';
import {
  bonusLines,
  cardLines,
  collectReasons,
  dieOf,
  expectedMode,
  windowLines,
  type EffectInput,
  type ReasonInput,
  type RollKind,
} from './roll-reasons.js';

const effect = (name: string, ...changes: [string, string][]): EffectInput => ({
  name,
  changes: changes.map(([key, value]) => ({ key, type: 'add', value })),
});

const cunning = effect(
  'Gnomish Cunning',
  ['system.abilities.int.save.roll.mode', '1'],
  ['system.abilities.wis.save.roll.mode', '1'],
  ['system.abilities.cha.save.roll.mode', '1']
);
const rage = effect('Rage', ['system.abilities.str.check.roll.mode', '1']);
const guidance = effect('Medicine Guidance', ['system.skills.med.bonuses.check', '1d4']);

const input = (roll: RollKind, extra: Partial<ReasonInput> = {}): ReasonInput => ({
  roll,
  effects: [],
  sheetModes: {},
  conditions: [],
  ...extra,
});

const save = (ability: string): RollKind => ({ type: 'save', ability });
const check = (ability: string): RollKind => ({ type: 'check', ability });
const skill = (id: string, ability: string): RollKind => ({ type: 'skill', ability, skill: id });

describe('collecting reasons', () => {
  it('names Gnomish Cunning on a Wisdom save, not on a Wisdom check', () => {
    const reasons = collectReasons(input(save('wis'), { effects: [cunning] }));
    expect(windowLines({ reasons, lit: 1 }, '1d20 + 4')).toEqual(['Advantage: Gnomish Cunning']);
    const plain = collectReasons(input(check('wis'), { effects: [cunning] }));
    expect(windowLines({ reasons: plain, lit: 0 }, '1d20 + 4')).toEqual([]);
  });

  it('names Rage on Athletics, through the Strength check path', () => {
    const reasons = collectReasons(input(skill('ath', 'str'), { effects: [rage] }));
    expect(windowLines({ reasons, lit: 1 }, '1d20')).toEqual(['Advantage: Rage']);
  });

  it('names Chain Mail on Stealth only', () => {
    const armor = { stealthArmor: 'Chain Mail' };
    const stealth = collectReasons(input(skill('ste', 'dex'), armor));
    expect(windowLines({ reasons: stealth, lit: -1 }, '1d20')).toEqual([
      'Disadvantage: Chain Mail',
    ]);
    const athletics = collectReasons(input(skill('ath', 'str'), armor));
    expect(windowLines({ reasons: athletics, lit: 0 }, '1d20')).toEqual([]);
  });

  it('says two reasons cancel out', () => {
    const reasons = collectReasons(
      input(skill('ath', 'str'), {
        effects: [rage],
        conditions: [{ effect: 'abilityCheckDisadvantage', name: 'Poisoned' }],
      })
    );
    expect(windowLines({ reasons, lit: 0 }, '1d20')).toEqual([
      'Normal: Rage and Poisoned cancel out',
    ]);
  });

  it('ignores a condition that does not touch the roll', () => {
    const reasons = collectReasons(
      input(save('wis'), {
        conditions: [{ effect: 'abilityCheckDisadvantage', name: 'Poisoned' }],
      })
    );
    expect(reasons.dis).toEqual([]);
  });

  it('shows Guidance on Medicine only', () => {
    const medicine = collectReasons(input(skill('med', 'wis'), { effects: [guidance] }));
    expect(windowLines({ reasons: medicine, lit: 0 }, '1d20 + 4 + 1d4')).toEqual([
      '+1d4: Medicine Guidance',
    ]);
    const perception = collectReasons(input(skill('prc', 'wis'), { effects: [guidance] }));
    expect(perception.bonus).toEqual([]);
  });

  it('reads AC5e lists and does not say a reason twice', () => {
    const reasons = collectReasons(
      input(skill('ath', 'str'), {
        effects: [rage],
        ac5e: {
          subject: { advantage: [{ label: 'rage' }, { label: 'Help', optin: true }, 'Aid'] },
          opponent: { advantage: [] },
        },
      })
    );
    expect(reasons.adv).toEqual(['Rage', 'Aid']);
  });

  it("leaves out AC5e's echoes of what dnd5e did", () => {
    const reasons = collectReasons(
      input(skill('ste', 'dex'), {
        stealthArmor: 'Chain Mail',
        ac5e: {
          subject: {
            disadvantage: ['System mode'],
            disadvantageNames: ['Armor (Imposes Stealth Disadvantage)'],
          },
        },
      })
    );
    expect(reasons.dis).toEqual(['Chain Mail']);
    expect(reasons.fromOpponent).toBe(false);
  });

  it('keeps "Not Proficient" armor, on Stealth and elsewhere', () => {
    const ac5e = { subject: { disadvantageNames: ['Armor (Not Proficient)'] } };
    for (const roll of [skill('ste', 'dex'), skill('ath', 'str')]) {
      const reasons = collectReasons(input(roll, { stealthArmor: 'Chain Mail', ac5e }));
      expect(reasons.dis).toContain('Armor (Not Proficient)');
    }
  });

  it('drops localised "System mode" with a detail, and names a ticked opt-in', () => {
    const reasons = collectReasons(
      input(save('con'), {
        labels: { systemMode: 'Systemtilstand', stealthArmor: 'x' },
        ac5e: {
          subject: {
            advantage: [
              'Systemtilstand (Concentration)',
              { label: 'Help', optin: true, id: 'h' },
              { label: 'Aid', optin: true, id: 'a' },
            ],
          },
          optinSelected: { h: true },
        },
      })
    );
    expect(reasons.adv).toEqual(['Help']);
  });

  it('marks reasons from the other side, and reads concentration modes', () => {
    const fromOther = collectReasons(
      input(save('dex'), { ac5e: { opponent: { advantage: ['Bless'] } } })
    );
    expect(fromOther.fromOpponent).toBe(true);
    const warCaster = collectReasons(
      input(
        { type: 'save', ability: 'con', concentration: true },
        { effects: [effect('War Caster', ['system.attributes.concentration.roll.mode', '1'])] }
      )
    );
    expect(warCaster.adv).toEqual(['War Caster']);
  });

  it('reads advantage rules on effects', () => {
    const rule: EffectInput = {
      name: 'Blessing',
      changes: [{ key: 'save', type: 'advantage', value: '1' }],
    };
    expect(collectReasons(input(save('con'), { effects: [rule] })).adv).toEqual(['Blessing']);
    expect(collectReasons(input(check('con'), { effects: [rule] })).adv).toEqual([]);
  });

  it('names a sheet setting', () => {
    const reasons = collectReasons(
      input(save('wis'), { sheetModes: { 'system.abilities.wis.save.roll.mode': 1 } })
    );
    expect(reasons.adv).toEqual(['set on the sheet']);
  });

  it('explains dice bonuses only', () => {
    expect(dieOf('1d4')).toBe('+1d4');
    expect(dieOf('- 1d4')).toBe('-1d4');
    expect(dieOf('(max(1, @abilities.wis.mod))')).toBeNull();
    const bane = effect('Bane', ['system.bonuses.abilities.save', '-1d4']);
    const bless = effect('Bless', ['system.rolls.ability.save.bonus', '+1d4']);
    const reasons = collectReasons(input(save('wis'), { effects: [bane, bless] }));
    expect(bonusLines(reasons, '1d20 - 1d4 + 1d4')).toEqual(['-1d4: Bane', '+1d4: Bless']);
  });

  it('keeps a bonus line back when the formula has no such die', () => {
    const reasons = collectReasons(input(skill('med', 'wis'), { effects: [guidance] }));
    expect(bonusLines(reasons, '1d20 + 4')).toEqual([]);
    expect(bonusLines(reasons, '1d20 + 11d4')).toEqual([]);
  });
});

describe('the trust rule', () => {
  const reasons = collectReasons(input(save('wis'), { effects: [cunning] }));

  it('shows no line when the reasons do not add up to the lit button', () => {
    expect(windowLines({ reasons, lit: 0 }, '1d20')).toEqual([]);
    expect(cardLines({ reasons, lit: 0 }, 0, '1d20')).toEqual([]);
  });

  it('expects normal for no reason', () => {
    expect(expectedMode({ adv: [], dis: [], bonus: [], fromOpponent: false })).toBe(0);
  });
});

describe('the chat card', () => {
  const none = { adv: [], dis: [], bonus: [], fromOpponent: false };
  const reasons = collectReasons(input(save('wis'), { effects: [cunning] }));

  it('repeats the reason when the lit button was used, or there was no window', () => {
    expect(cardLines({ reasons, lit: 1 }, 1, '1d20')).toEqual(['Advantage: Gnomish Cunning']);
    expect(cardLines({ reasons, lit: null }, 1, '1d20')).toEqual(['Advantage: Gnomish Cunning']);
  });

  it('says another button was picked in the window', () => {
    expect(cardLines({ reasons: none, lit: 0 }, 1, '1d20')).toEqual([
      'Advantage: picked in the window',
    ]);
    expect(cardLines({ reasons, lit: 1 }, 0, '1d20')).toEqual([
      'Normal: picked in the window (Gnomish Cunning gives advantage)',
    ]);
  });

  it('does not say what the sheet gives when the reasons do not explain it', () => {
    expect(cardLines({ reasons, lit: 0 }, -1, '1d20')).toEqual([
      'Disadvantage: picked in the window',
    ]);
  });

  it('shows nothing on a plain roll', () => {
    expect(cardLines({ reasons: none, lit: 0 }, 0, '1d20 + 2')).toEqual([]);
  });
});
