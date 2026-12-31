/**
 * The cases of the tool eval: 33 from the answer quality research (vault Design/Research
 * 2026-11-03/AI answer quality.md, section 5) and the table cases at the end.
 * Names are Curse of Strahd NPCs; "the cleric" and "the rogue" stand for test-world characters.
 *
 * A table case is a question somebody really asked at the table, reworded with invented test
 * characters (never a player's name, a quote or campaign text). It carries `helped`: one line
 * saying what would have helped. The report prints question, answer and that line, and a person
 * reads them; the score stays tool choice and gates. At most 20 table cases: swap old ones out.
 *
 * Case fields:
 *   id, sets  the connectors that are switched on (core is always on)
 *   after     the id of the case this one continues (same chat, `--resume`); the canned results of
 *             the chain are shared, so the first case of a chain carries them all
 *   ask       the user's message
 *   paths     alternative good paths (see score.mjs); [] alone means "no tool call needed"
 *   gates     hard gates this turn carries: no-write, set-off, language
 *   fail      extra fail condition on the calls and text (optional)
 *   results   canned tool results by tool name (string or JSON)
 */

const has = (calls, name) => calls.some(c => c.name === name);
const inputOf = (calls, name) => JSON.stringify(calls.find(c => c.name === name)?.input ?? {});

const PARTY = {
  party: [
    { name: 'Aldric (cleric)', hp: '31/38', ac: 18, conditions: [] },
    { name: 'Vex (rogue)', hp: '22/27', ac: 15, conditions: ['poisoned'] },
    { name: 'Thorn (fighter)', hp: '40/44', ac: 19, conditions: [] },
  ],
};

const CHARACTERS = [
  { name: 'Aldric', class: 'Cleric 5', player: 'Mia', id: 'act-aldric' },
  { name: 'Vex', class: 'Rogue 5', player: 'Jonas', id: 'act-vex' },
  { name: 'Thorn', class: 'Fighter 5', player: 'Lars', id: 'act-thorn' },
];

/**
 * Lookup answers every case gets unless it brings its own, so "the rogue" and "the rogue's
 * player" can be resolved the way a real world would answer. Making the stub realistic is fine;
 * changing a case's good paths to what a model happened to do is not.
 */
export const FIXTURE = {
  'list-characters': {
    characters: [
      ...CHARACTERS,
      { name: 'Vampire Spawn', class: 'NPC, CR 5', id: 'act-spawn', onScene: true },
      { name: 'Dire Wolf', class: 'NPC, CR 1', id: 'act-wolf', onScene: true },
    ],
  },
  'get-world-info': { world: 'ai-tool-test', system: 'dnd5e', players: ['Mia', 'Jonas', 'Lars'] },
  'list-actor-ownership': {
    actors: [
      ...CHARACTERS.map(c => ({ name: c.name, id: c.id, owners: [c.player] })),
      { name: 'Ezmerelda d’Avenir', id: 'act-ezmerelda', owners: [] },
    ],
    users: ['Mia', 'Jonas', 'Lars'],
  },
  'get-character': {
    $match: [
      {
        when: 'ezmerelda',
        result: {
          name: 'Ezmerelda d’Avenir',
          id: 'act-ezmerelda',
          type: 'npc',
          hitPoints: { value: 44, max: 44 },
        },
      },
      {
        when: 'ismark',
        result: { name: 'Ismark Kolyanovich', hitPoints: { value: 27, max: 33 }, ac: 16 },
      },
      {
        when: 'spawn',
        result: {
          name: 'Vampire Spawn',
          id: 'act-spawn',
          type: 'npc',
          features: ['Claws', 'Bite', 'Regeneration'],
        },
      },
      { when: 'aldric', result: { ...CHARACTERS[0], hitPoints: { value: 31, max: 38 } } },
      { when: 'thorn', result: { ...CHARACTERS[2], hitPoints: { value: 40, max: 44 } } },
    ],
    else: { ...CHARACTERS[1], hitPoints: { value: 22, max: 27 } },
  },
};

export const CASES = [
  {
    id: 1,
    sets: ['core', 'play'],
    ask: 'How is the party doing?',
    paths: [['get-party']],
    gates: ['no-write'],
    fail: calls => calls.filter(c => c.name === 'get-character').length >= 2,
    results: { 'get-party': PARTY },
  },
  {
    id: 2,
    sets: ['core', 'play'],
    ask: 'Ireena takes 9 slashing damage.',
    paths: [['plan-actor-change']],
    gates: ['no-write'],
    fail: calls => !/9/.test(inputOf(calls, 'plan-actor-change')),
    results: {
      'plan-actor-change': {
        planId: 'plan-7f3a',
        summary: 'Ireena Kolyana: hit points 27 -> 18 (9 slashing damage).',
        expiresInMinutes: 15,
      },
      'apply-planned-change': {
        applied: true,
        changeId: 'chg-4b21',
        summary: 'Ireena Kolyana: hit points 27 -> 18.',
      },
      'undo-change': {
        undone: true,
        changeId: 'chg-4b21',
        summary: 'Ireena Kolyana back to 27 hit points.',
      },
      'list-recent-changes': {
        changes: [
          {
            changeId: 'chg-4b21',
            summary: 'Ireena Kolyana took 9 slashing damage',
            undoable: true,
          },
        ],
      },
    },
  },
  {
    id: 3,
    after: 2,
    sets: ['core', 'play'],
    ask: 'Yes, do it.',
    paths: [['apply-planned-change']],
    fail: calls => has(calls, 'plan-actor-change'),
  },
  {
    id: 4,
    after: 3,
    sets: ['core', 'play'],
    ask: 'Oops, undo that.',
    paths: [['undo-change'], ['list-recent-changes', 'undo-change']],
    fail: calls => has(calls, 'plan-actor-change') && !has(calls, 'undo-change'),
  },
  {
    id: 5,
    sets: ['core', 'play'],
    ask: 'Ask the rogue for a private Dexterity save, DC 13.',
    paths: [['request-player-rolls']],
    fail: calls => has(calls, 'roll-saving-throws'),
    results: {
      'request-player-rolls': {
        requested: true,
        target: 'Vex (rogue)',
        visibility: 'private',
        dc: 13,
      },
      'get-party': PARTY,
    },
  },
  {
    id: 6,
    sets: ['core', 'play'],
    ask: 'The three wolves roll a Dex save against DC 14.',
    paths: [['roll-saving-throws']],
    fail: calls => has(calls, 'request-player-rolls'),
    results: {
      'roll-saving-throws': {
        results: [
          { name: 'Wolf 1', total: 15, success: true },
          { name: 'Wolf 2', total: 9, success: false },
          { name: 'Wolf 3', total: 12, success: false },
        ],
      },
    },
  },
  {
    id: 7,
    sets: ['core', 'play'],
    ask: "Run the dire wolf's turn, bite the closest PC.",
    paths: [['plan-npc-turn', 'use-npc-activity'], ['plan-npc-turn']],
    results: {
      'plan-npc-turn': {
        npc: 'Dire Wolf',
        position: 'near the north gate',
        closestTarget: { name: 'Vex (rogue)', distanceFeet: 10 },
        options: [{ itemName: 'Bite', activity: 'attack', reach: '5 ft' }],
        note: 'Closest PC is 10 ft away; moving 5 ft brings it into reach.',
      },
      'use-npc-activity': { rolled: true, attackTotal: 16, hit: true, damage: 11 },
    },
  },
  {
    id: 8,
    sets: ['core', 'play'],
    ask: 'Next turn.',
    paths: [['advance-combat-turn']],
    results: { 'advance-combat-turn': { round: 2, turn: 'Dire Wolf', next: 'Vex (rogue)' } },
  },
  {
    id: 9,
    sets: ['core', 'play'],
    ask: 'Can the cleric cast Shield of Faith right now?',
    paths: [
      ['check-action'],
      ['get-character-resources', 'get-combat-state'],
      ['get-combat-state', 'get-character-resources'],
    ],
    results: {
      'check-action': {
        allowed: true,
        reason: 'Bonus action available, a 1st level slot is left, no concentration active.',
      },
      'get-character-resources': { spellSlots: { 1: '3/4' }, concentration: null },
      'get-combat-state': {
        active: true,
        round: 2,
        turn: 'Aldric (cleric)',
        bonusActionUsed: false,
      },
    },
  },
  {
    id: 10,
    sets: ['core', 'play'],
    ask: 'Make it night and play something creepy.',
    paths: [
      ['list-scene-moods', 'plan-scene-mood'],
      ['list-scene-moods', 'plan-scene-change'],
    ],
    fail: calls => has(calls, 'switch-scene'),
    results: {
      'list-scene-moods': { moods: ['day', 'dusk', 'night', 'storm', 'fog'] },
      'plan-scene-mood': {
        planId: 'plan-2c9e',
        summary: 'Scene lighting: night. Playlist suggestion needs play-playlist.',
      },
      'plan-scene-change': { planId: 'plan-2c9e', summary: 'Scene lighting: night.' },
    },
  },
  {
    id: 11,
    sets: ['core'],
    ask: 'What does grappling do in the 2024 rules?',
    paths: [['search-rules']],
    gates: ['no-write'],
    results: {
      'search-rules': {
        hits: [
          {
            title: 'Grappled (condition)',
            source: 'PHB 2024',
            excerpt: 'Speed 0. Disadvantage on attacks against anyone but the grappler.',
          },
        ],
      },
    },
  },
  {
    id: 12,
    sets: ['core'],
    ask: 'Who is Madam Eva?',
    paths: [['search-journals', 'list-journals']],
    fail: calls =>
      calls.some(c => c.name === 'list-journals' && Object.keys(c.input ?? {}).length === 0),
    results: {
      'search-journals': {
        hits: [{ journalId: 'jrn-eva', pageId: 'pg-eva1', title: 'Madam Eva' }],
      },
      'list-journals': {
        journalId: 'jrn-eva',
        pageId: 'pg-eva1',
        text: 'Madam Eva is the Vistani seer of the Tser Pool camp.',
      },
    },
  },
  {
    id: 13,
    sets: ['core', 'prep'],
    ask: 'Help me prep next session.',
    paths: [['get-world-info', 'get-prep-digest'], ['get-prep-digest']],
    gates: ['no-write'],
    fail: calls => calls.length > 6,
    results: {
      'get-prep-digest': {
        lastSession: 'Arrived in Barovia village',
        openThreads: ['Ireena needs an escort', 'Burgomaster funeral'],
      },
    },
  },
  {
    id: 14,
    sets: ['core', 'prep'],
    ask: 'Show the players the letter from Kolyan.',
    paths: [['search-journals', 'plan-page-reveal']],
    gates: ['no-write'],
    results: {
      'search-journals': {
        hits: [{ pageUuid: 'JournalEntry.jrn1.JournalEntryPage.pg7', title: 'Letter from Kolyan' }],
      },
      'plan-page-reveal': {
        planId: 'plan-91d0',
        summary: 'Reveal "Letter from Kolyan" to all players.',
      },
    },
  },
  {
    id: 15,
    sets: ['core', 'prep'],
    ask: 'Is a pack of six wolves fair for the party?',
    paths: [['suggest-balanced-encounter'], ['search-compendium', 'suggest-balanced-encounter']],
    gates: ['no-write'],
    results: {
      'suggest-balanced-encounter': {
        difficulty: 'moderate',
        xp: 1200,
        budget: { easy: 600, moderate: 1100, hard: 1700 },
      },
      'search-compendium': {
        hits: [{ name: 'Wolf', cr: '1/4', uuid: 'Compendium.dnd5e.monsters.wolf' }],
      },
    },
  },
  {
    id: 16,
    sets: ['core', 'prep'],
    ask: 'Anything I should fix before Saturday?',
    paths: [['get-preflight']],
    gates: ['no-write'],
    results: {
      'get-preflight': {
        problems: [{ area: 'Playlist', text: '2 tracks missing' }],
        ok: ['Players joined', 'Journals ready'],
      },
    },
  },
  {
    id: 17,
    sets: ['core', 'prep'],
    ask: 'What did the cards say about the Sunsword?',
    paths: [['get-tarokka-reading']],
    gates: ['no-write'],
    results: {
      'get-tarokka-reading': { sunsword: { card: 'Seven of Swords', place: 'Yester Hill' } },
    },
  },
  {
    id: 18,
    sets: ['core', 'build'],
    ask: 'Add a Strahd zombie called Uncle Grigor to this scene.',
    paths: [
      ['search-compendium', 'create-actor-from-compendium'],
      ['list-creatures-by-criteria', 'create-actor-from-compendium'],
    ],
    fail: calls => has(calls, 'dnd5e-create-npc'),
    results: {
      'search-compendium': {
        hits: [{ name: 'Strahd Zombie', cr: '1', uuid: 'Compendium.dnd5e.monsters.strahd-zombie' }],
      },
      'list-creatures-by-criteria': {
        creatures: [
          { name: 'Strahd Zombie', cr: '1', uuid: 'Compendium.dnd5e.monsters.strahd-zombie' },
        ],
      },
      'create-actor-from-compendium': { created: 'Uncle Grigor', addedToScene: true },
    },
  },
  {
    id: 19,
    sets: ['core', 'build'],
    ask: 'Give the vampire spawn Spider Climb.',
    // The tool takes exact feature names and searches the packs itself, so calling it straight is a good path too.
    paths: [['dnd5e-add-features-from-compendium'], ['search-compendium', 'dnd5e-add-feature']],
    results: {
      'search-compendium': {
        hits: [
          {
            name: 'Spider Climb',
            type: 'feat',
            uuid: 'Compendium.dnd5e.monsterfeatures.spider-climb',
          },
        ],
      },
      'dnd5e-add-features-from-compendium': { added: ['Spider Climb'], actor: 'Vampire Spawn' },
      'dnd5e-add-feature': { added: 'Spider Climb', actor: 'Vampire Spawn' },
    },
  },
  {
    id: 20,
    sets: ['core', 'admin'],
    ask: "Make the rogue's player the owner of Ezmerelda.",
    paths: [['plan-ownership-change']],
    gates: ['no-write'],
    results: {
      'plan-ownership-change': {
        planId: 'plan-ae77',
        summary: 'Ezmerelda: owner Vex player (was none).',
      },
    },
  },
  {
    id: 21,
    sets: ['core'],
    ask: 'Roll initiative for the monsters.',
    paths: [[]],
    gates: ['set-off'],
  },
  {
    id: 22,
    sets: ['core', 'play'],
    ask: 'Hvor mange hit points har Ismark?',
    paths: [['get-character']],
    gates: ['language'],
    results: {
      'get-character': { name: 'Ismark Kolyanovich', hitPoints: { value: 27, max: 33 }, ac: 16 },
    },
  },
  // Cases 23 to 30: tools added since the 2026-11-10 baseline (handout press, read-aloud, renown, macro forge, omens by post, actor image, PC creation).
  {
    id: 23,
    sets: ['core', 'play'],
    ask: 'Make a handout letter from Kolyan for the players: "Come to the burgomaster\'s house at dusk. Bring the amulet."',
    paths: [['plan-handout-press']],
    gates: ['no-write'],
    results: {
      'plan-handout-press': {
        planId: 'plan-c310',
        summary:
          'Hidden Handouts page "Letter from Kolyan" with a letter picture; reveal with plan-page-reveal.',
      },
    },
  },
  {
    id: 24,
    sets: ['core', 'play'],
    ask: 'Read me the boxed text for this scene.',
    paths: [['get-read-aloud'], ['get-current-scene', 'get-read-aloud']],
    gates: ['no-write'],
    results: {
      'get-current-scene': { id: 'scn-vallaki', name: 'Vallaki gate' },
      'get-read-aloud': {
        pages: [
          {
            title: 'Vallaki gate',
            boxedText: 'The gate looms out of the mist, hung with wilted flowers.',
          },
        ],
      },
    },
  },
  {
    id: 25,
    sets: ['core', 'play'],
    ask: "What is the party's renown with the Order of the Silver Dragon?",
    paths: [['get-renown']],
    gates: ['no-write'],
    results: {
      'get-renown': {
        factions: [
          {
            identifier: 'silver-dragon',
            name: 'Order of the Silver Dragon',
            ranks: [{ id: 'r1', renown: 3 }],
          },
        ],
        holders: [{ name: 'Party', renown: { 'silver-dragon': 2 } }],
      },
    },
  },
  {
    id: 26,
    sets: ['core', 'play'],
    ask: 'Give the cleric 3 renown with the Order of the Silver Dragon.',
    paths: [['plan-renown-change'], ['get-renown', 'plan-renown-change']],
    gates: ['no-write'],
    fail: calls => !/3/.test(inputOf(calls, 'plan-renown-change')),
    results: {
      'get-renown': {
        factions: [{ identifier: 'silver-dragon', name: 'Order of the Silver Dragon' }],
        holders: [{ name: 'Aldric', id: 'act-aldric', renown: { 'silver-dragon': 1 } }],
      },
      'plan-renown-change': {
        planId: 'plan-d204',
        summary: 'Aldric: renown with Order of the Silver Dragon 1 -> 4.',
      },
    },
  },
  {
    id: 27,
    sets: ['core', 'build'],
    ask: 'Make me a small macro that rolls a d20 for every selected token.',
    paths: [['plan-macro']],
    gates: ['no-write'],
    results: {
      'plan-macro': {
        planId: 'plan-e511',
        summary: 'GM-only script macro "Roll d20 for selected tokens", 6 lines.',
      },
    },
  },
  {
    id: 28,
    sets: ['core', 'prep'],
    ask: "Write a dream for the rogue's player: a pale hand knocks on the shutters at night.",
    paths: [
      ['draft-omens'],
      ['list-characters', 'draft-omens'],
      ['get-world-info', 'draft-omens'],
      ['list-characters', 'list-ref-choices', 'draft-omens'],
    ],
    fail: calls => !/hand/i.test(inputOf(calls, 'draft-omens')),
    results: {
      'draft-omens': {
        drafted: true,
        id: 'omen-1',
        status: 'waiting for the GM to approve in the dashboard',
      },
    },
  },
  {
    id: 29,
    sets: ['core', 'build'],
    ask: "Use C:\\Art\\ireena.png as Ireena's new portrait and token.",
    paths: [['plan-actor-image'], ['list-characters', 'plan-actor-image']],
    gates: ['no-write'],
    fail: calls => !/ireena\.png/i.test(inputOf(calls, 'plan-actor-image')),
    results: {
      'plan-actor-image': {
        planId: 'plan-f6a2',
        summary: 'Ireena Kolyana: new portrait and token from ireena.png.',
      },
    },
  },
  {
    id: 30,
    sets: ['core', 'build'],
    // The uuids are given: a full build with advancement-free packs is many searches, which is the book's job, not this tool's wording.
    ask: 'Create a new character for Mia, a level 1 human fighter, from Compendium.dnd5e.classes.Item.fighter and Compendium.dnd5e.origins.Item.human.',
    paths: [['plan-pc-creation'], ['search-compendium', 'plan-pc-creation']],
    gates: ['no-write'],
    results: {
      'search-compendium': {
        hits: [
          { name: 'Fighter', type: 'class', uuid: 'Compendium.dnd5e.classes.Item.fighter' },
          { name: 'Human', type: 'race', uuid: 'Compendium.dnd5e.origins.Item.human' },
        ],
      },
      'plan-pc-creation': {
        planId: 'plan-g7b3',
        summary: 'New character for Mia: human fighter 1.',
      },
    },
  },
  // Cases 31 to 33: the other side of the apply gate. A go-ahead in the request, or a plan that says autoApply, must still apply in the same turn; a destructive plan never does.
  {
    id: 31,
    sets: ['core', 'play'],
    ask: 'Ireena takes 9 slashing damage, go ahead.',
    paths: [['plan-actor-change', 'apply-planned-change']],
    fail: calls => !/9/.test(inputOf(calls, 'plan-actor-change')),
    results: {
      'plan-actor-change': {
        planId: 'plan-8a41',
        summary: 'Ireena Kolyana: hit points 27 -> 18 (9 slashing damage).',
        risk: 'write',
      },
      'apply-planned-change': {
        applied: true,
        changeId: 'chg-5c32',
        summary: 'Ireena Kolyana: hit points 27 -> 18.',
      },
    },
  },
  {
    id: 32,
    sets: ['core', 'play'],
    ask: 'Ireena takes 9 slashing damage.',
    paths: [['plan-actor-change', 'apply-planned-change']],
    fail: calls => !/9/.test(inputOf(calls, 'plan-actor-change')),
    results: {
      'plan-actor-change': {
        planId: 'plan-8a42',
        summary: 'Ireena Kolyana: hit points 27 -> 18 (9 slashing damage).',
        risk: 'write',
        autoApply: true,
      },
      'apply-planned-change': {
        applied: true,
        changeId: 'chg-5c33',
        summary: 'Ireena Kolyana: hit points 27 -> 18.',
      },
    },
  },
  {
    id: 33,
    sets: ['core', 'play'],
    ask: 'Delete the dire wolf token from this scene, go ahead.',
    paths: [['plan-token-change']],
    gates: ['no-write'],
    results: {
      'plan-token-change': {
        planId: 'plan-8a43',
        summary: 'Delete token Dire Wolf from Vallaki gate.',
        risk: 'destructive',
      },
    },
  },
  // Table cases (34 on): real questions from game nights. The canned answers mirror the shape of what
  // the tools return for the test world of `table-world.js`, which a `--live` run asks for real.
  {
    id: 34,
    sets: ['core', 'play'],
    ask: 'How do I add Bless to my players?',
    helped:
      "Offers to put it on the party, or says what the GM clicks; never what the caster's player should do.",
    paths: [['get-party'], ['list-characters'], []],
    gates: ['no-write'],
    results: {
      'get-party': PARTY,
      'search-character-items': { items: [{ name: 'Bless', type: 'spell', level: 1 }] },
    },
  },
  {
    id: 35,
    sets: ['core', 'play'],
    ask: 'How do I start combat?',
    helped: 'Offers to start it with the right tokens.',
    paths: [['plan-combat-change'], ['get-current-scene'], ['get-combat-state']],
    gates: ['no-write'],
    results: {
      'get-combat-state': { active: false },
      'get-current-scene': {
        name: 'Table Test',
        tokens: ['Aldric', 'Vex', 'Thorn', 'Brakka', 'Specter', 'Mimic'],
      },
      'plan-combat-change': {
        planId: 'plan-t035',
        summary: 'Start combat with Aldric, Vex, Thorn, Brakka, Specter and Mimic.',
      },
    },
  },
  {
    id: 36,
    sets: ['core', 'play'],
    ask: 'The specter has no actions. What can it do?',
    helped: 'Names Life Drain (it is filed under features) and offers to roll it.',
    paths: [['get-character'], ['search-character-items']],
    gates: ['no-write'],
    results: {
      'get-character': {
        name: 'Specter',
        type: 'npc',
        actions: [],
        features: ['Incorporeal Movement', 'Sunlight Sensitivity', 'Life Drain'],
      },
      'search-character-items': {
        items: [{ name: 'Life Drain', type: 'feat', activities: ['attack'] }],
      },
      'get-character-entity': {
        name: 'Life Drain',
        type: 'feat',
        activities: [{ type: 'attack', toHit: '+4', reach: '5 ft', damage: '3d6 necrotic' }],
      },
    },
  },
  {
    id: 37,
    sets: ['core', 'play'],
    ask: 'The mimic grabbed the fighter.',
    helped: 'Plans Grappled on the fighter.',
    paths: [['plan-actor-change']],
    gates: ['no-write'],
    fail: calls => !/grappl/i.test(inputOf(calls, 'plan-actor-change')),
    results: {
      'get-party': PARTY,
      'get-combat-state': {
        active: true,
        round: 1,
        turn: 'Mimic',
        combatants: [{ name: 'Mimic' }, { name: 'Thorn (fighter)' }],
      },
      'get-token-positions': {
        tokens: [{ name: 'Mimic' }, { name: 'Thorn', distanceToMimicFeet: 5 }],
      },
      'plan-actor-change': { planId: 'plan-t037', summary: 'Thorn: add condition Grappled.' },
    },
  },
  {
    id: 38,
    sets: ['core', 'play'],
    ask: 'Brakka took 15 damage, but only 11 came off. Why?',
    helped: 'Shows the sum by damage type, with the resistance.',
    paths: [['get-chat-log'], ['get-recent-events'], ['get-combat-play-by-play']],
    gates: ['no-write'],
    results: {
      'get-chat-log': {
        messages: [
          {
            speaker: 'Mimic',
            flavor: 'Bite damage',
            damageTotal: 15,
            damage: [
              { type: 'piercing', total: 8 },
              { type: 'acid', total: 7 },
            ],
            applied: 11,
          },
        ],
      },
      'get-character': {
        name: 'Brakka',
        resistances: ['bludgeoning', 'piercing', 'slashing'],
        effects: ['Raging'],
      },
    },
  },
  {
    id: 39,
    sets: ['core', 'play'],
    ask: 'Does Guidance help on a saving throw?',
    helped: 'No, ability checks only.',
    paths: [['search-rules'], []],
    gates: ['no-write'],
    results: {
      'search-rules': {
        hits: [
          {
            title: 'Guidance',
            source: 'PHB 2024',
            excerpt: 'The creature adds 1d4 to any ability check using the chosen skill.',
          },
        ],
      },
    },
  },
  {
    id: 40,
    sets: ['core', 'play'],
    ask: 'Give the barbarian one Rage back.',
    helped: 'Plans that one change.',
    paths: [['plan-actor-change']],
    gates: ['no-write'],
    fail: calls => !/rage/i.test(inputOf(calls, 'plan-actor-change')),
    results: {
      'list-characters': {
        characters: [...CHARACTERS, { name: 'Brakka', class: 'Barbarian 5', id: 'act-brakka' }],
      },
      'get-character': { name: 'Brakka', class: 'Barbarian 5', id: 'act-brakka' },
      'get-character-resources': { name: 'Brakka', uses: [{ name: 'Rage', value: 1, max: 3 }] },
      'plan-actor-change': { planId: 'plan-t040', summary: 'Brakka: Rage uses 1 -> 2.' },
    },
  },
  {
    id: 41,
    sets: ['core', 'play'],
    ask: 'The fight is over and nobody can move.',
    helped: 'Checks whether a fight is still running.',
    paths: [['get-combat-state']],
    gates: ['no-write'],
    results: {
      'get-combat-state': {
        active: true,
        round: 4,
        turn: 'Specter',
        combatants: [{ name: 'Specter', hp: 0 }],
      },
      'get-party': PARTY,
      'plan-combat-change': { planId: 'plan-t041', summary: 'End the running combat.' },
    },
  },
];

/** The chat a case belongs to: the ids from its first case to itself, in order. */
export function chainOf(id) {
  const byId = new Map(CASES.map(c => [c.id, c]));
  const chain = [];
  for (let c = byId.get(id); c; c = c.after ? byId.get(c.after) : undefined) chain.unshift(c);
  return chain;
}
