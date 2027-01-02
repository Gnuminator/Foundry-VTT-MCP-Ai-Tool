# Changelog

## Unreleased

## v0.39.0 (released 2027-01-02): one bar for your turn, buffs and Shield that apply themselves, and ready for Foundry 14.371

**Wire contracts:** nothing was renamed or removed: no tool, bridge handler, module id, socket channel or settings namespace. Additive: optional `waitingOnDialog`, spell `method`, agenda `unclear`, `rules` and `unsorted` counts, the `fight` option of `plan-room-setup` practice, the `notice-spots` module request, the `gm.whoSees` query between browsers and a `client-health` record kind kept in its own file. `roll-npc-check` may now leave out `formula` and `total` while the roll waits on a dialog.

### Fixes

- **A roll that stops on a dialog says so:** with Automated Conditions 5e, an attack can open the roll dialog in the GM's window ("Cannot See Target"). `use-npc-activity`, `roll-npc-check` and `use-item` with `rollAttack` now answer within a second that it is waiting there, instead of timing out or saying the roll was made. The GM's button press posts the roll, and for `use-npc-activity` the damage after it.
- **Removed users are forgotten:** the dashboard drops a user that no longer exists in the world,
  so it stops asking for that player's sheet every minute. A sheet read that fails now names the
  player in the log, once per reason (dashboard-ghost-player).
- **Co-GM dashboard small fixes:** the turn card shows spell slots and pact slots together and none
  for at-will or innate spells; a failed feat read on a creature's actions says so; a handout opened
  before picking a name counts as read; a cleared paper draft says why; Turn on for tonight says
  when it started no play session; an older fight read no longer overwrites a newer one; the player
  view hides creature names for a moment after a nap instead of using old visibility; the pinned live
  window tabs to the roll under way first, and a long roll list gets more room in tall windows.

### Added

- **Bring the party here**, a button in the AI Tool toolbar: faded copies of the party follow your mouse on free squares, and one click teleports them there without showing the way. A list ticks who comes (the selected tokens only, if you have some selected), summons come with their owner, a party member without a token on the map is added, and **Undo** takes all of it back.
- "Fight here": one window (in the AI Tool group and as a button beside the crossed swords) that
  ticks the heroes and what they can see, sets up the encounter and rolls for the monsters. A
  **practice fight** scene (`plan-room-setup` with `action: practice`, `fight: true`) lets the GM try
  it, and practice stays out of the play log and fight stats.
- The question Foundry asks after a long drag of a player's token now has **Jump there**: the token teleports straight to where you dropped it, so the players see nothing on the way. **Walk there** moves it as before, and **Cancel** is still the default.
- A ripple note ("Passer det stadig?"): when the session notes are finished, Claude compares what
  happened with the GM's prepared pages and lists only what no longer fits, in the GM vault. It is a
  step in the session-notes skill and a recipe in the GM cookbook.
- Casting **Shield** now puts its +5 AC on the caster at once, with no Apply button and no GM click, whoever is targeted. It ends when the caster's next turn starts, pressing Apply as well does not add a second +5, and refunding the slot takes it away. Only the spell itself is matched, never an item that is merely called Shield.

### Dashboard

- **The dashboard naps when nobody is there:** with no page open, no one but the Assistant GM in the
  world and no play session, it asks Foundry far less often after 10 minutes (new events and who is
  online once a minute, the rest every 10 minutes). Opening a page wakes it at once and shows
  "waking up" for a moment rather than an old fight; a person joining is noticed within about a
  minute. If it cannot tell who is online, it stays awake (`DASHBOARD_BRIDGE_USER` names the
  Assistant GM).
- **The usage log counts real use:** a text box counts when someone types in it, not when the page
  puts the cursor there, and the Party and Handouts cards side by side count as one look
  (`dash.during.view`) (glance-report).
- **A quiet strip:** selecting a token on the map now shows only its name and an **Act** button,
  with no damage form, monster buttons or conditions until you press it. Clicking a creature's card
  opens everything at once, as before. An amount you are typing stays on the first creature until
  Apply or Cancel. In the Foundry live window the roll buttons stay at the bottom and no longer
  move when the controls open (I-212).

### Dependencies

- **Security updates for the open dependency alerts:** `cross-spawn`, `domutils`, `parse5`, `ws` (the
  bridge's connection library), `hono`, `minimatch` and, in the narration lock file, `filelock` are on
  fixed versions. `htmlparser2` moved from 10 to 12, which the fixed `domutils` needs.

### Module

- **My turn strip and the End your turn question:** on a player's own turn a small bar above the
  hotbar shows the action, bonus action, reaction and End turn. Ending a turn with the action unused
  asks once ("You still have your action."), whichever button or key ended it; a second End turn
  always ends it. A per-player setting turns the strip off; the GM never sees it (I-201).
- **Fewer ways to start a fight wrong:** an empty encounter is used again instead of a second one
  being made, **Start Combat** with nobody in the fight says "Nobody is in this fight yet." and does
  nothing, and adding a hidden creature asks the GM whether to keep it in the fight (hidden from the
  players) or take it out (I-193, first part).
- **Clicks inside Foundry are counted.** The usage log now records which of Foundry's own controls
  get used: hotbar, sheet tabs, skills, saves, items, chat cards, roll dialogs, sidebar, token HUD,
  combat tracker, journals and keyboard shortcuts, as fixed names only (never item names or typed
  text). World setting **AI Tool: Count clicks in Foundry** switches it off; it is on by default.
- **Buffs from the cast card:** cast Bless or another buff with friends targeted and they get the
  effect at once, with no Apply and no GM click. With nobody targeted, the card shows the party's
  faces; click to give it, click a gold face to take it off. Concentration ending takes it from
  everyone. It can be turned off in the module settings (I-196).
- **The damage button in the My turn strip:** after your own attack roll the strip shows the weapon
  or spell and the total, with one big button, **If it hits: roll damage** (**Roll critical damage**
  after a natural 20), which does what the card's Damage button does. It never says whether the
  attack hit. A save spell gets **Roll damage**. **It missed** clears it, so does rolling from the
  chat card or the end of the turn, and an opportunity attack brings it up on another's turn (I-204).
- **Notice:** a new AI Tool button marks a place on the map. The first character to walk in with a
  high enough passive Perception or Investigation gets one private line, and the spot can belong to
  one named character. The line and difficulty are kept on the AI Tool server, not in the Foundry
  world, so the server must be running (wall-gives-away, I-231 with I-199).
- **Is it me or the server:** one user you choose (setting "AI Tool: Who sees slow browsers", nobody
  by default) sees a small note beside a player's name in the Players list when that player's map
  has been slow for a full minute, their connection for a few minutes, or their browser has stopped
  answering. Nobody else sees anything and no player gets a message. Each browser's frame rate and delay are saved with the
  night's data in `sessions/<date>.health.jsonl`, apart from the play log (I-208).
- **Ready in the My turn strip:** on your turn, with the action unused, press **Ready**, pick a
  weapon attack or cantrip and say when. The table gets a chat line and your token a gold
  hourglass; **Now! Attack** later opens the normal attack window and counts as your reaction,
  **Let it go** drops it, and it is gone when your next turn starts or the fight ends (I-206).
- **The roll window says why:** saving throws, ability checks and skill checks show one line per
  reason above the formula ("Advantage: Gnomish Cunning", "+1d4: Medicine Guidance"), and the chat
  card repeats it. A button other than the sheet's shows "picked in the window" on the card. The
  line only explains and never changes a roll; on a creature no player owns, only the GM sees it
  (I-209).
- **A Shield prompt when you are hit (a trial):** the new setting "AI Tool: Shield prompt for" names characters. When a monster's attack hits one of them and Shield is possible, a small bar on that player's screen says whether it would make the attack miss, with Cast Shield and Take the hit (I-203).
- **Who can see this creature?** Right-click a creature and a face for each player under the token
  menu says who sees it now, who saw it earlier, who has not seen it, and who did not answer. Each
  player's own browser answers, so nothing is worked out on the GM's side. A guide for the GM, in
  English and Danish (I-194).

### Changed

- The dashboard's Start combat no longer ticks hidden hostile tokens.

### Voice and session notes

- **A short table note replaces the read-aloud agenda:** open lines are sorted into rules questions,
  lines for the GM, tool trouble and chatter. Rules get a short answer with the book's name, which the
  user approves before anyone sees it, and a table house rule beats the book. A line for the GM that
  nobody raises again in two sessions drops off. `get-prep-digest` now serves only the GM's lines
  (I-218).
- **The GM's yes before the players read the recap:** `session-notes gm-recap send` DMs the approved recap
  to the GM with the buttons "Ja, den må deles" and "Noget er forkert". A yes marks the session approved on
  the PC, a "something is wrong" answer is forwarded to the owner, and a replaced recap's buttons do nothing
  (I-224). Needs the Discord bot on the Pi updated; `--plain` asks in text until then.

### Obsidian

- **Usage note:** most used and not used per person and per session, never-used module controls one
  line per area, and the share of Foundry clicks that fell outside the list. A module's own window
  no longer shows as an unknown name.

### Tests

- **Test kit:** the Automated Animations and Calendaria scenario no longer hangs on an attack
  dialog. Automated Conditions 5e opened it on the unlit kit scene, so the scenario now keeps
  those rolls fast-forwarded while it rolls, and names the dialog if one still opens. The Actor
  Studio resume scenario also presses upstream's button on the sheet (`kit-calendar-unarmed`).
- **Real table questions are tool eval cases:** eight questions from a game night, reworded with
  invented characters, run in `npm run tool-eval`; the report shows question, Claude's answer and
  what would have helped, and `--live` asks them against a test server's real tools (I-220).
- **`usage:calls -- --pi` works again:** it reads only the days asked for and leaves the dashboard's
  lines on the Pi; the wrong note about an old connector build is gone.
- **Actor Studio resume, both builds:** the `studio-resume` kit scenario also works on Actor Studio
  builds that use upstream's own resume (2.15.1-aitool.1 on), where the offer appears when the
  unfinished sheet is opened.
- **Merge train clears leftover fights:** before the live steps, the train deletes any fight another
  session left in the test world. One left running made the write sweep act on the wrong fight and
  stopped the merge runner on 2026-12-31.
- **The merge train waits for the map:** when another test left a different scene active on the test
  server, the merge runner looked at the map before it was drawn and stopped. It now waits until
  Test Arena is viewed and drawn.
- **Test kit knows the new buttons:** the Foundry controls scenario accepts Notice, Fight here and Bring
  the party here in the AI Tool group, and a player's own My turn strip setting.

### Tools

- **Lane plugin refreshed:** the session-notes skill in the lane kit plugin matches the repo again.
- **Lane plugin refreshed again before v0.39.0:** the session-notes and foundry-modules skills in the plugin match the repo.
- **Lane plugin kept in step:** the foundry-modules skill in the plugin matches the repo after the latest module note.
- **Release posts as cards:** `announce.mjs card` sends a Discord card from a JSON file, with pictures
  and link buttons, and `card preview` sends it to your own DM with the bot first. The Pi's separate
  "The server now runs" line is gone from the next release, because the card says it (discord-post-cards).

### Session notes

- **The names check asks about fewer ordinary words** (I-227): words from the word lists, or heard
  clearly in lowercase at least twice across the recordings, are left out and named with their counts
  on the page's last line; words heard once that look like no known name, and common first names and
  brands, are folded under "Probably nothing" (left unanswered they count as not a name for that night
  only). Words close to a party character stay, ordinary words inside a longer name no longer count as
  known names, answers already given are kept, and the listening cards also cut clips from a table
  recording's single track.
- **Recaps from the transcript:** the `session-notes` skill now says how the personal recap DMs and the
  `#session-notes` post are written: as prose from the transcript with real quotes and moments, with a
  Sources list outside the message, secrets only in their owner's DM, and nothing sent before the
  exact texts are OK'd.
- **Trouble list and prove list:** after a real game the `session-notes` skill has Claude read the
  whole transcript next to the night's logs and list what failed or slowed the table, with times,
  waiting minutes and likely cause; say what the dashboard was opened for; and keep a list of fixes
  that have not been seen working in play (I-223, I-216, I-214).

### Orange Pi

- **Fewer false alarms:** the game-night watch no longer reports the recorder as down for a quiet speaker or a record
  nudge, and `deployed-state` no longer calls a unit or container a crash loop for restarts older than 24 hours.
- **Small fixes to the stage scripts:** stage 21 waits for the recreated dashboard to be healthy; stage 5 refuses a
  short commit id with a clear message; `set-user-password` warns before it replaces another world's test login and
  stage 39 tries that login; stages 3 and 14 say that a world last verified on an older Foundry needs one manual
  launch; the deploy and watch docs match the containers that exist now.
- **Ready for Foundry 14.371:** the Pi images and stage 2 use Node 24.22.3, which 14.371 needs.
- **dnd5e 6.1.2:** stage 14 now tries 6.1.2 (release zip pinned by its sha256).
- **Signing in to the Pi from the PC:** with 14.371 and `proxySSL` on, `http://foundry-pi:30000`
  reloads the join page. The test kit's Pi soak opens its own ssh forward to `127.0.0.1`, and the
  kit session, stage 3 and the docs give the forward to use.
- **Plan B can bring its own Node.js:** the scripts try a Node unpacked under `C:\FoundryPlanB\node` first, so Foundry
  14.371 (Node 24.22.3) runs without changing the PC's installed Node.
- **Actor Studio pin:** stage 13 now installs our fork's `2.15.1-aitool.1`, built on upstream Actor Studio 2.15.1. Resuming an unfinished character uses upstream's own resume, and skipping past an empty choice step no longer throws an error. The player guide describes the new resume; the Pi keeps the old build until it is installed there. A character left half-built on the older build probably cannot be resumed afterwards, so finish or delete any before the Pi update.

### Docs

- **Quick card for fights:** two ways to take more than one target (Shift+T, or right-click a name in
  the turn order) (quick-card-targets).
- The players' quick card (English and Danish) has a line on Ready.
- **Fight card and Shield:** the quick card (English and Danish) says that casting Shield adds the +5 AC
  at once, with no Apply.

### Bridge

- **Call log says which PC asked:** a GM connector's calls carry its short install id, and "who uses
  what" and `usage:calls` count calls per PC (in "who uses what" the number is in the report's data;
  the board does not show it yet). A page that refreshes itself (the same tool every 30 seconds) is counted
  apart from what people asked, and no longer counts as "last seen".
- **A much smaller call log:** the dashboard's successful reads are now one line per tool per hour
  with a count (about 34 KB a day instead of 10.7 MB, measured by replaying one day from the Pi).

### Changes

- The pre-flight check now counts Foundry 14.371 with dnd5e 6.1.2 as the tested versions.

## v0.38.0 (released 2026-12-28): players run their own summons, Rage stays on the one who rages, and nobody is stuck after a fight

**Wire contracts:** additive only. New optional fields: `effects` on an item in the character details and `turnOf` on a combatant that acts on its owner's turn. `plan-foundry-setup` can also set a player's assigned character. No tool, bridge handler, module id, socket channel or settings namespace was renamed or removed.

### Added

- A damage card with two or more damage types now shows each one and the total under the number
  ("9 piercing + 3 acid = 12"), and says what a target's resistance, immunity or vulnerability
  takes off. The split is for everyone who sees the card; the resistance line only for the GM and
  the target's owner.
- The GM's live feed shows the split on a damage roll and, when damage is applied from a card, what
  resistance took off ("acid resisted (−2)"). The player page's damage-roll line ends in the same
  split (numbers it already listed) and never says what was resisted.
- A Pi script (`set-user-password`) that sets a new password for one user in one world, typed by you at a
  hidden prompt, with a copy of the users database kept and an undo. For `TestGM` the password is also kept on
  the Pi in a root-only file, `test-gm.env`.

### Fixes

- **Fight start in the play log when another GM starts it:** the module now reads the start from the
  combat update, so it is recorded whichever browser holds the link. Fight length and the planned
  difficulty in the play statistics no longer fall back to the session start.
- **Damage credit across GM browsers:** damage applied from a chat card in one GM's browser is
  credited to that roll in the logs, however long after the roll it was clicked.
- **Monk's Combat Details with a headless GM:** we pin our own build of the module, `14.03-aitool.2`, which lets "next turn" work through the Assistant GM browser, stops the errors it logged in a fight and adds the Dead effect only once.
- **Players stay free when a fight ends:** Monk's TokenBar is now set not to switch to Combat Turn movement. In that mode one empty leftover fight locked every player after the real fight was deleted. Not Your Turn still blocks out-of-turn moves (Backlog move-lock-after-combat).

### Session notes

- **Found items the GM should create:** after a session the notes list what the characters found
  that is on nobody's sheet (bags included), on the GM summary page, in a note to the GM that is
  sent only after approval, and in the prep ritual. Nothing is created by itself; unclear finds are
  asked about; players never see it.

### Docs

- **A one-page fight card for the GM** (English and Danish): start a fight with the right tokens,
  see whose turn it is, undo a wrong click, close windows with the X, ready an action, and when
  Guidance and Gnomish Cunning count (backlog gm-combat-card).
- **Quick card for players:** one printed page for fights, in English and Danish: targeting, the
  damage button, saving throws, a plain d20, Shield and what to do after a wrong click:
  <https://gnuminator.github.io/Foundry-VTT-MCP-Ai-Tool/player/quick-card/> (player-quick-card).
- **Wiki printing:** a printed page no longer ends with an empty sheet.

### Module

- **Assign a player's character:** `plan-foundry-setup` (area `user`) can now set or clear a player's
  assigned character, with preview, apply and undo. Hotbar item macros need it when no token is
  selected ("No selected or assigned actor could be found"). Only a player character the player can
  already open and nobody else has; a Gamemaster is never changed.
- **Players run their own summons:** a player character's summon (the Eldritch Cannon and the
  like) joins the fight under its owner and shares the owner's turn, so "next turn" passes over it.
  The owner can drag it on their turn even with Not Your Turn blocking moves, and dismisses it from
  its token; at 0 hit points it leaves the tracker.
- **Ask before a long drag of a player's token:** when the GM drags a player character farther than
  6 squares, Foundry asks first, so a wrong drop does not show the player rooms on another floor.
  The setting can change the distance or switch it off (rooms-shown-early).
- **A Self feature stays on its user:** using a feature or spell that is set to target Self (such as
  Rage or Shield) now lists only your own token on the chat card, so Apply no longer puts it on
  whatever you had targeted. Attacks and saving throws are left as they were.

### MCP tools

- **Effects on items and features can be read:** `get-character-entity` now lists an item's effects (changes, duration, disabled, transfer), and an effect that sits on an item can be looked up by name or ID, which names the item (before: "Entity not found"). Several matches are listed instead of picking one.

### Changed

- **Recorder waits 15 minutes before it reports a silent speaker:** the #gm-bot message and the dashboard's amber "has not been recorded" line used to come after 5 minutes, which was too soon at the table. Stream errors and rejoin trouble are reported as fast as before. Needs a Discord bot update on the Pi.

### Dashboard

- **The fight strip updates after Undo:** an Undo used within a few seconds left the old hit points on screen. The dashboard window you press Undo in now reads the fight again.
- **The player page on a phone:** the party stash sits below the fight and the feed and starts folded, and a handout you are reading stays open when the page reconnects or a new one arrives.
- **Clicking a token no longer takes the keyboard from Foundry:** the damage box only takes the keyboard when you pick the creature in the strip itself.
- **Typed text is kept:** closing the paper sheets or Tarokka drawer keeps what you typed until you apply it.

### Orange Pi

- **Actor Studio pin:** stage 13 now installs our fork's `2.12.1-aitool.2`, where spells added by the Spells tab keep their effect links, so Bless and the like can be applied again. Spells added earlier stay broken until removed and added again.

### Installer

- **Automatic updates no longer miss their chance when Claude Desktop is open:** the updater used to skip the update until the next sign-in, and on a PC where Claude Desktop starts early that could repeat every day. It now downloads the update, waits in the background and installs it when you quit Claude Desktop. "Update the client now" still works while it waits.

## v0.37.0 (released 2026-12-25): the highest initiative goes first, Claude says why something failed, and one world can be put back on its own

**Wire contracts:** additive only. New optional fields: `firstTurn` in the combat answers, `rulesVersion` in the world info and `scenesWithoutNavName` in the pre-flight answer. No tool, bridge handler, module id, socket channel or settings namespace was renamed or removed.

### Fixes

- **GM coach:** it now also packs the plain Foundry pages, so links between the guides work inside
  it. Its draft Foundry UI pages carry one status line, without CSS selectors, file paths or
  per-line marks. It no longer opens every answer with the same phrase, and it reads the table's
  house rules only when a ruling is needed (rv-table-help).
- **Guides:** showing a picture and a player who did not get one are now in the cookbook and
  troubleshooting. The dashboard restart steps say **Turn on**, not **Start session**, which would
  read **End session**. The TV page says that **NPC on stage** shows on the TV, and the player links
  are described as optional (rv-table-help).
- **Feature switches:** the features page lists all of them, in English and Danish, including
  Campaign pages, Actor images, Token rings, Foundry setup and Macro forge. The README, glossary and
  Asking Claude lists are complete, and a test keeps the features page matched to the module
  (rv-table-help).
- **A fight started by Claude or the dashboard now gives the first turn to the highest
  initiative,** and everyone acts in round 1. Before, the turn stayed on one creature picked
  before anybody had rolled. It holds for every way of rolling (our tools, a player's own roll,
  Foundry's combat tracker) until somebody advances the turn.
- **Creatures with the same name:** when a name fits several tokens or combatants, the AI now asks
  which one you mean and lists their ids, instead of picking the first one. This covers damage,
  rolls, rests, turns, initiative, item targets and character lookups.
- **Monsters on the map:** asking about a placed monster's resources, effects or items, or having
  it use an item, now works on the token on the map, not on the entry in the sidebar.
- **Limited monster attacks are spent:** when Claude or the dashboard uses an NPC attack that has
  uses, a recharge or a spell slot (a giant spider's Web, say), it is now used up, and refused when
  nothing is left.
- **Suggested encounters** can offer creatures of CR 1/8, 1/4 and 1/2, which low-level parties need.
- The Actor Studio notes now name the fork version the table runs (2.12.1-aitool.1) instead of 2.10.5-aitool.13.
- **Claude is told why a tool failed:** ten tools (create-actor-from-compendium, the NPC and feature
  builders and the quest journal tools) answered "An unexpected error occurred" for everything from
  writes being off to Foundry being closed. They now pass the real reason on.
- **Not connected is not "requires D&D 5e":** a world that could not be read is no longer reported as
  another game system, and the first "not connected" answer tells Claude to tell the GM and not to
  retry.
- **Changing music replaces it:** `play-playlist` stops the other playing playlists (not soundboards)
  first, and fails with the reason for a playlist that does not exist, has no sounds or is a
  soundboard, instead of reporting success.
- **New creatures land on the map:** creatures added to a scene are placed inside the map, not in the
  padding around it, and not on top of each other or of tokens already there.
- **Quest journal updates keep the text:** a completion or failure note on a page that ends another
  way was dropped while the tool said "verified". It is now added at the end, and "verified" means
  the saved page holds the new text.
- **Monster search with filters:** with the creature index on, a filtered search now looks at the name
  you typed and at every filter (CR, type, size, alignment, spellcaster, legendary) before it cuts the
  list, so "lich" plus undead no longer answers with a Zombie. While the index is still building it says
  so instead of guessing from names.
- **Nothing lost to the limit:** name searches collect every match before sorting, so an exact match in
  a later pack is found. Both the search and the creature list report how many matched, and the
  creature list says how to see the rest.
- **Fraction CRs:** "1/8", "1/4" and "1/2" are read as fractions, not as 1.
- **Built attacks keep your choices:** the ability you pick and "not proficient" are applied under both
  2014 and 2024 rules. When you pick no ability, the system decides for a melee attack, as on its own monsters: a finesse or
  natural weapon uses the better of Strength and Dexterity, and a ranged attack without finesse uses
  Dexterity.
- **Imports follow the world:** spells and features come from the 2014 or 2024 SRD packs to match the
  world's rules unless you say otherwise, and the reply names which was used. A feature import leaves
  classes and subclasses out and says why.
- **Module errors say whose screen:** the list only covers the one browser the tool is connected
  through, and now says which user that is.
- **Claude's NPC chat lines use the token's name:** an NPC now speaks under the name of its token on
  the active scene, not the actor's name (which can be the creature type behind a named character).
  When that name is not clear, the message is refused and the choices are listed; an NPC with no
  token there, but a differently named one elsewhere, needs its token placed on the active scene. A
  speaker that matches nothing is refused too, instead of posting as the GM. Player characters keep
  their own name.
- **A monster on another map stays out of the players' feed:** damaging it or giving it a condition
  no longer shows players a line with its name. Players' names and token lists also follow the
  active scene, not the one the GM is viewing.
- **Scenes without a Navigation Name:** players see their real name in the navigation and loading
  bars. The pre-flight check now warns about them, and `switch-scene` says so in its reply.

### Tools

- **Higher context lines for 3D sessions:** a session that loaded the `3d-character` skill, or one
  titled "3D: ..." or "3D characters", now plans its handover at 350k and is out by 450k. Other
  sessions keep 200k and 250k, and lanes 250k and 300k.

### Development

- **Smaller Claude Code sessions:** a hook stops a whole large file (over 24k characters) from being
  dumped into a session, by Read, `cat` or `Get-Content`, and asks for a part of it. Sessions and
  review agents run at medium effort, and the planner lists sessions in short form.
- **Cloudflare guard in modes that do not ask:** the Claude Code hook now denies a Cloudflare write
  in bypass permissions and the other modes where an approval prompt would be answered without the
  user. Reads still run in every mode.

### Content

- **Eberron: Forge of the Artificer:** the official module is on the Strahd module list (licensed, keep). Its 2024 Artificer, five subclasses, Eberron species, backgrounds, feats and equipment go into the players' packs through the seven-book baseline, are Actor Studio sources and are searched by rules search. Tasha's Artificer (the class, Infusions, Specialist and the four subclasses) is no longer copied to the players' packs, so a search for "Artificer" gives one class; the old entries stay in `aitool-content`.

### Orange Pi

- **Gemstones pack (stage 38):** a player-visible world pack "Gemstones" with the 52 PHB 2014 gems (names, prices and icons only) plus Diamond (300, 500 and 1,000 gp) and Diamond dust (100 gp) for Revivify, Raise Dead, Resurrection, Greater Restoration and Stoneskin. The seven-book filter had kept the gems out, so players found no Diamond (Backlog gem-pack).
- **A world played on Plan B can go back to the Pi:** `restore.ps1` records what it restored, and
  `push-back.ps1` uses that record. The world's active modules are named as already on the Pi, and
  assets the Pi already has (or lacks too) no longer stop the push-back. A file added or changed on
  the PC that the bundle does not carry still does; `-AllowNewFiles` goes on.
- **Plan B game night checks:** `start.ps1 -GameNight` refuses an old restore (`-AllowOld` overrides),
  `check.ps1` reports an answering Pi as a problem on a game night, and both name a version
  difference between the restored module and the tool on the PC. The runbook says Plan B works at
  the table only for now.
- **Rebuild page:** the steps for rebuilding the Pi now include the public address (stage 12 and
  `MODE=tunnel`), stages 17, 18 and 19, `NO_SNAPSHOT=1` on a new card, the files to copy to the Pi
  before stages 3, 5, 29 and 35, how to switch the nightly snapshot on, and that the check world
  needs `FORCE_WORLD=1` and a switch back afterwards (rv-pi-fails).
- **Restore one world:** the new stage 39 puts a single world back from the Pi's own nightly restic
  snapshots. It checks the restored copy before anything stops, moves the current world aside instead
  of deleting it, puts it back if a step fails, has a dry run and an undo, and says when the GM logins
  on the Pi no longer match the restored users (rv-pi-fails).
- **Back up after a session:** the after-session page has a step that starts the Pi's backup and copies
  it to the PC once the players have left, so a session's play is not on one disk until the night.
- **A second backup the same day keeps the first:** the Pi's and the PC's clean-up now keep every
  snapshot from the last two days, so a backup after a session no longer removes that day's 04:30
  one. The Pi needs stage 6 run again, and the PC's checkout needs the new `pull-restic.ps1`.
- **The game-night watch reports a dashboard with the split off:** the dashboard check now fails when
  `/api/health` says `splitEnabled: false`. The watch on the Pi gets this when stage 29 is run again.
- **The bridge log survives a deploy:** on the container stack the bridge writes its log at info level
  into the data folder (`logs/mcp-server.log`), not the container's own `/tmp`.

### Tests

- **Rest scenarios with book modules:** the test kit now removes a spell slot key that a rest added to
  a test hero (a module's own spellcasting method, such as `dragonmarked`), so the hero is put back
  as it was.
- **Test kit reports:** `kit:run` now removes report folders older than the newest 40 in the kit home (the same 40 the runs note keeps). The folder of the run in progress is always kept.
- **Does core still throw on a begun fight?** New full-kit scenario `combat-guard-core` takes the combat guard off in the GM page, creates a Combat already begun, records whether Foundry still throws, puts the guard back and deletes the probe fight. It fails when core no longer throws, with the advice to remove the guard.
- **Test kit hero builder:** the Trait audit in `createHero` only looks at the class and subclass this call added, so an existing hero no longer gets a false "dnd5e never offered the step" warning.
- **Macro guarded writes:** a test now pins that unsetting a forbidden Macro key is refused, and one test title no longer claims more than it checks.

### Added

- **A "Right now" page for the GM** (English and Danish): short steps for showing a picture, a
  player who sees black, a torch, hiding a name, starting a fight, a text Claude won't translate, a
  black TV and recording. The GM coach opens it first during a game. The combat guide no longer
  offers **Create Combat** as a way to start a fight: it makes an empty encounter.

### Dashboard

- **NPC on stage works from its buttons:** every press on the card ended in "Confirmation required". The buttons now send the confirmation like other one-click actions, and with GM Actions off they say so.
- **My character says when its numbers are old:** after two failed reads a bar at the top says "Last updated 20:14, not refreshing", and a read that never answers gives up after 10 seconds.
- **The damage and condition bar no longer covers the creature list:** in the narrow views (the Live window in Foundry, the strip pane) the bar takes at most half the height and scrolls on its own.
- **Handouts say what they know:** a tick means the player opened the handout on the player page (reading it in Foundry is not counted). "Show it now" now says "sent to players", a second message names who was connected and who was not, and a failed chat notice is shown.
- **A lost answer is no longer treated as "nothing happened":** when the bridge gets no answer from Foundry it says so with a fixed code, and the forms keep what you typed from being sent twice. "Post results to chat" and "Nudge" say "check chat" instead of posting again, and a popup or chat notice with no answer reads as not confirmed.
- **Pre-flight no longer says "ready" when it could not check:** the header button and the panel count the checks that did not run ("could not check 3"), and two help texts were reworded for an outage. Switches that could not be read count as not checked, and right after a restart a player vault that has not had its first pass yet is only a note, with one more quiet run shortly after when something could not be checked.
- **On the Pi's container stack the dashboard no longer comes up without the GM/player split:** with
  `DASHBOARD_REQUIRE_SPLIT=1` (set in `deploy/pi/compose.yml`) it refuses to start, with a log line saying what to fix, when neither `GM_DASHBOARD_TOKEN`
  nor `GM_EMAILS` is set, for example when `dashboard-access.env` is missing. Before, every visitor was then the GM.
  Stage 5 and stage 24 (`up`, `cutover`) refuse first, with nothing changed. Other setups, the systemd units included,
  are unchanged.
- **Turn on also starts the play session:** every **Turn on** button now marks the play session when
  none is running, as **Start session** does, so the Pi's game-night watch starts either way. A
  running session is left alone.

## v0.36.1 (released 2026-12-15): a bot that keeps knocking until Discord lets it in, and Share Media pictures every player can see

**Wire contracts:** additive only. The Discord bot's status endpoint gains a `loginError` field. No tool, bridge handler, module id, socket channel or settings namespace changed.

### Discord bot

- **The bot no longer stays offline after a late network at boot:** on 2026-12-12 the Pi rebooted, the bot started before DNS worked and its one login attempt failed (`getaddrinfo EAI_AGAIN discord.com`). It then sat offline for three days while the container looked healthy. A failed login at startup is now retried for ever (5 s growing to 60 s, one log line per attempt, a fresh client each time). A refused login (invalid token, disallowed intents) is not retried: one clear line and exit code 1. A failure in `main()` now exits the process instead of leaving it idle behind the status port. If the client is still not logged in after 10 minutes and nothing records, the bot exits so Docker starts a fresh one.
- **A bot that is not logged in shows as such:** the status endpoint adds `loginError` next to `loggedIn`, the container health check fails on `loggedIn: false` (`start_period` now 120 s), and the dashboard's Recorder dot shows red "bot not logged in to Discord". A gateway that dropped and never came back (a reset token) counts as not logged in too. Stage 5 no longer waits for the bot's health: a bot that cannot log in gives a warning there, not a failed update and rollback advice.

### Fixes

- **Players see the Share Media history:** a picture the GM shared to all users while a player was offline never showed in that player's Media History tab, so the tab looked empty. The AI Tool module now lists every player on pictures shared to all users, when the GM loads and after every share. Players online at the time reload to see older shares.

## v0.36.0 (released 2026-12-11): Actor Studio 2.12.1, the dnd5e 6.1.1 module pins and a bridge link that survives a slow read

**Wire contracts:** additive only. The Discord bot's status endpoint gains a `loggedIn` field. No tool, bridge handler, module id, socket channel or settings namespace changed.

### Orange Pi

- **Actor Studio moves to upstream 2.12.1:** the fork is now `2.12.1-aitool.1` (upstream 2.12.1 merged into our patches; the counter restarts on a new upstream base). Stage 13 and stage 25's `pinned.json` both pin it (`npm run studio:pin-check` agrees), the release zip is on the fork's GitHub releases. Upstream now fixes the jQuery selector error and defaults usage tracking off itself, and filters the Spells tab by the dnd5e class lists too; we keep a strict gate on top of that because upstream's filter let Chaos Bolt through to the Wizard. Rehearsed on test server B (dnd5e 6.1.1, PHB 3.0.0): `heroes-studio`, `player-character-creation` and `studio-resume` pass. The stage 13 rerun on the Pi installs it.
- **Test kit:** `studio-resume` recognises fork builds on a newer upstream base (it read the build number with a pattern that knew only `2.10.5-aitool.N`).
- **The AI tools' GM connection says so when it gives up:** when the assistant GM watcher has restarted its browser three times in six hours and stops trying, the crash guard posts one plain line to #gm-bot (no GM connection, the AI tools will not work, the GM joining the world brings them back, otherwise the admin restarts the gm-browser container) and one more when the connection is back. The guard's line for a failing gm-browser container now names the GM link too. Takes effect when stage 32 (and the stage that installs the watcher) is next run on the Pi.
- **deployed-state reads what a game night needs:** on the Compose stack the Pi health check now also reports Foundry's active world (a trial or kit world is a warning that names it), the bridge's Foundry module link, free space on the data disk, the Discord bot's status endpoint (answers and logged in), and fails for an expected service that has no container at all. The bot's status endpoint gains a `loggedIn` field for it (backlog `deployed-state-game-night`).
- **Module pins bumped for the dnd5e 6.1.1 switch:** the archive and `pinned.json` now hold 3ds-atlas 1.7.5, automated-conditions-5e 14.612.3.1, calendaria 1.4.12, combat-tracker-dock 5.1.0, dae 14.0.23, dd-import 6.1.2, dice-so-nice 6.4.6, fxmaster 8.5.1, JB2A_DnD5e 0.9.5, polyglot 2.11.1, racoozes-free-battlemaps 1.2.9, sequencer 4.3.2, vtta-tokenizer 5.1.0 and dnd5e 6.1.1, and racooze-map-library 1.2.69 is pinned for the first time. The `foundryvtt-actor-studio` pin moves from `2.10.5-aitool.5` to the `2.10.5-aitool.14` that runs on the test server, so stage 25 no longer sees an old pin. Rehearsed on test server B (dnd5e 6.1.1, PHB 3.0.0; server A is held on 6.0.6): the full modules-all kit passed, including monsters-odd and module-load, and a separate `live:roundtrip` on B passed. A stage 25 run on the Pi installs the bumped set.
- **Stage 12 and `set-tunnel-token.sh` know the tunnel container:** once stage 24 `MODE=tunnel` has moved cloudflared into the Compose stack, stage 12 keeps its password refusals and the apt install but writes, enables and starts no unit and checks the container's health and `/ready`; `set-tunnel-token.sh` writes the same root-only token file and recreates the container instead of restarting the unit (it now needs `lib-stack.sh` beside it). Both refuse while the cloudflared unit runs next to the container, or after a cut-off `MODE=tunnel`. Without the container both behave as before (Backlog: pi-compose-cloudflared-stages).
- **Syncthing moves into the Compose stack and back:** `24-compose.sh MODE=syncthing` records the unit's device ID, folders, paths and options, refuses unless every folder is idle with nothing to fetch and no conflict files, stops and disables the Syncthing unit, starts the `syncthing` container on the same home folder and compares every recorded value; any mismatch or an unhealthy container puts the unit back by itself. `MODE=syncthing-back` returns to the unit with the same device ID, and `MODE=rollback` stops the container before it starts the unit. Status and dry runs show both sides, and a unit and a container running together is refused. `deployed-state.sh`, the soak and the rebuild drill (`-SyncthingSide`) read Syncthing from whichever side runs it (Backlog: pi-compose-syncthing-stage24).
- **Stage 13 pins Actor Studio `2.10.5-aitool.14`:** the stage still pinned `aitool.13` and refused on 2026-12-10, because stage 25 had already installed `aitool.14` (the downgrade guard held, nothing changed). The pin and its sha256 now match stage 25's. `npm run studio:pin-check` also compares stage 13's pin with the module archive's `pinned.json` and fails (exit 4) when the two differ, so the stages cannot drift apart again. The stage 13 rerun on the Pi waits for the next release sitting.
- **Stage 25 refuses to install an older module version:** in a dry run and with `APPLY=1` the stage compares the installed version of every module it would change with the pinned one (numbers by value, so `aitool.13` is newer than `aitool.5`, and a pre-release is older than its release). A pin that is older than what is installed stops the whole run before anything changes, with one line per module naming the installed and the pinned version. `ALLOW_DOWNGRADE=<id>[,<id>]` lets that module through (the dry run says so). This closes the stale `actor-studio` pin that a full stage 25 run would have rolled back on the Pi.

### Tests

- **The /record handlers are testable:** `/record start`, `stop` and `status`, the stream-error report and the memo download moved out of `bot.ts` into `record-handlers.ts`, which takes Discord and the voice connection as arguments. New tests cover a failed voice join, a stopped recording finalising every file, one speaker's file failing while the others keep recording, an oversize memo, the recorder config parsing and a full disk (ENOSPC) ending a session cleanly. No behaviour change.
- **Secret canary for My character:** the seeded-secret suite now also reads `/api/me`, the party stash, the party sheets and the party print page as a player, and checks that no GM secret and nothing of another player's private sheet comes back, and that a player cannot ask for another player's link (audit gap 7).
- **Dashboard write routes:** server tests for the GM Actions gate on the tool route (off, confirm, destructive confirm, reads free), the live sweep helper, the draft tray, the omens steps, tool permissions and the theme and GM Actions switches, each also refusing a player token (audit gap 1).
- **dnd5e 6.1.1 is the expected version:** the tested pair behind the pre-flight check, the kit world's verified version and the kit's fakes name dnd5e 6.1.1, and the docs and skills that gave 6.0.6 or PHB 2.2.0 as the current version now say 6.1.1 and PHB 3.0.0. The Pi proof step names `search-books` (player tool) next to `search-rules`, and the `player-connector` kit scenario has a step where a player token finds a Players Handbook passage with `search-books` on the modules-all profile.
- **Guarded writes by document type:** one table-driven test file now applies and undoes a create, an update and a delete of a Scene, Combat, Combatant, journal page, Wall, Region, Playlist and Folder through `applyGuardedOps`. A Macro create with a command a plan may not write, a Macro create from another feature, and a Macro update of `command`, `type` or `ownership` are refused, and removing either of those two checks turns a test red. The change journal now has a create, update and delete test for lights, sounds, tiles, drawings, regions, levels and measured templates.
- **JB2A webm console error is a known third-party finding:** the failed load of the JB2A artwork `Circle_Icon_4sec_400x400.webm` (`net::ERR_CACHE_OPERATION_NOT_SUPPORTED`, seen in `player-character-creation`) no longer shows as a NEW console group, so the dnd5e 6.1.1 full-kit chain does not stop on it. Only that one file is excused (`kit-jb2a-webm-console`).
- **Game Settings waits for its search filter:** the foundry-controls settings step opens Game Settings and now waits until the window is fully rendered and its debounced search filter has fired, so a quick close no longer makes Foundry core's filter (run through the settings window Monk's Player Settings replaces) fail with "reading 'querySelector'" on the GM page. The kit still fails on that error anywhere else (`kit-foundry-controls-monks-settings-race`).
- **The Foundry mock now defaults to dnd5e 6:** a test world made without a version reports the version this release was tested on, taken from one shared constant instead of 4.0.0. The captured-shapes contract now checks all 26 captured kinds, and fails when a new capture has no case.
- **Module handler gaps:** `setNpcOnStage` (a player character is refused, duplicate names, clear, and the TV text never carries a name the players do not know), the campaign dashboard status toggle (saved status, GM click cycle, player refusal, save failure) and the visibility rules for LIMITED and OBSERVER owners now have tests. `showJournalPage` for a player below OBSERVER is pinned: it is not refused, it asks Foundry to show with `force: false`.

### Fixes

- **The dashboard no longer drops its link to the bridge when one read is slow:** a read that
  timed out (the 4 second recording-health check on a world with many modules, or any 15 second
  read) tore the whole control socket down, so every call in flight on it failed with "The
  dashboard lost its link to the bridge" and the link reopened 15 to 30 seconds later. The socket
  now comes down only when nothing at all has come back for a whole request window; a slow call
  fails alone. A timed-out request and a closed channel now log a warning with the reason
  (Backlog `modules-all-bridge-link-flake`).
- **One home for the project's folders:** the test servers (`C:\FoundryTest`, B, C, the archive) and the
  campaign copies now follow `FVTT_DATA_DIR` the same way Plan B and `FoundryAI` already did, so they can
  move under `C:\FoundryData` without a path edit; nothing changes until a folder is moved. The merge
  runner's gate checkout defaults to `.aux\gate` inside the project folder (the old `-gate` sibling is
  used while it still exists), and `.aux` is ignored by git and lint.
- **Test kit: the player's hero can attack, and a legacy Paladin gets Charisma:** the kit gave its player the first level 5 hero, which under PHB 3.0.0 is the Artificer with no weapon and no Unarmed Strike, so the ac5e roll mode and animations scenarios could not attack. The player now gets the first level 5 hero that has an Unarmed Strike. The 2014 Paladin had Charisma 8 and so no Divine Sense uses at level 20; it now gets Strength 15 and Charisma 14 like the PHB Paladin (`kit-artificer-no-weapon`, `kit-divine-sense-uses`).
- **Test kit: a Trait step dnd5e never offers is a SYSTEM finding, not a kit one:** when the advancement manager skips a Trait choice the audit still finds open (the imported Scout's Survivalist (Expertise) at level 3), the check now says "dnd5e never offered the step" and files it as SYSTEM, which a known entry can cover (`kit-scout-expertise-l3`).
- **Test kit, the recharge probe puts the monster back:** the effect sweep at the end of a probe's restore waited for late effects only after a use, not after a recharge roll, and ran before the chat messages were deleted. It now runs last and waits up to 400 ms for a quiet moment after both. The first fix (waiting after a use) did not cover Faerie Dragon (Older) in the licensed full run of 2026-12-06 on dnd5e 6.1.1.
- **Test kit, monster probes put the monster back:** the restore after a probe now repeats its sweep for effects until none has landed for a moment (a use can add an effect after it returned). The licensed full run of 2026-12-06 failed on one of 339 monsters this way (Faerie Dragon (Older), "effects"); the same scenario passed on a rerun.
- **Test kit: the known monks-tokenbar page error list now covers the `refresh` one:** monks-tokenbar 14.01 throws on a null (`refresh`) on the player page when a world setting is saved, which failed foundry-controls in licensed full. Third-party code; it joins the `buttons` error already excused, and only when Foundry names the module in the message (`kit-tokenbar-refresh-console`).
- **My character with another world open:** a player whose private link belongs to a world that is not the open one now sees "Another world is open right now. Try again later." and the page keeps what it showed, instead of "This link is not valid". Only a key nobody knows still gets the not-valid message.
- **Player connector, plain words when the table is offline:** once a player's login is verified, "the table is offline" and "this login is not a player here" now come back with one plain sentence ("The table is not open right now. Try again in a little while." and "This login is not set up as a player at this table. Ask your GM to check it.") instead of an empty answer. Answers before the login is verified stay empty. The header and a test title now say eight player tools, not five.
- **`live:roundtrip` runs on test server B or C:** `node scripts/live-roundtrip.mjs --server B` uses B's dashboard (3101) and bridge control port (31524), read from `scripts/test-env/servers.json`, so a roundtrip no longer waits for server A. It still refuses the live bridge ports 31414 to 31416 and every port that is not the chosen server's dashboard or control port; the guard has a unit test (`roundtrip-server-b`).
- **Pi check world provisioning survives a reload that ends the session:** after Foundry reloaded the page while the module was enabled, the Assistant GM driver waited 120 s for a game that never came, because the page had come back at the join screen. The wait now joins again when it sees the join screen, and says so if it still cannot get in (`stage5-check-world-provision-navigation`).

### Docs

- **GM pages say how recording and notes work today:** Danni types `/record start` and `/record stop` (the Manage Server role is needed), `After each session` now has the `/record stop` step, and the notes run is described as started by hand by the tool admin until the weekly online nights. A player's voice track is taken out by the tool admin on request. Danish twins updated.
- **One answer to "which tool sets do I switch on tonight":** the GM pages now agree: Core, Play and Prep for a game night, Core and Prep (and Build for NPCs) for prep. Getting started points at **Turn on for tonight** for the Tarokka and handout switches, the Claude plans page no longer says "before session 0", and "Update the client" matches the installer (Enter keeps the stored Client ID; the Start-menu "Update the client now" exists for every install). The Danish getting-started page got its Ordliste section. A test fails when the pages name different sets.
- **Two module errors at ready on the Pi explained and accepted:** the Dice Tray and Monk's Little Details `insertAdjacentElement` errors come from the headless Assistant GM client, where the tray most likely never renders, not from dnd5e 6.1.1; both module pages say so (`pi-611-module-errors-ready`).
- **Player guide: what is recorded, a diary recipe, the Obsidian device ID step:** the player README now lists page button presses, opened handouts, downtime, diary entries, the portrait and the player's own helper chats, each with who can read it and how it is removed, and no longer names a person. The cookbook has a "Write a diary entry" recipe and no session 0 ahead of it. Obsidian step 3 says who replies and that the reply carries the server's device ID. English and Danish.
- **The player helper guide leads with the web address way:** `docs/player/dnd-helper.md` and its Danish twin now start with the web address way (its own short needs list, a check that names eight tools, and troubleshooting for the code mail, a wrong email, reconnecting and the table being off). The extension is the second way, with its own needs and nine tools.
- **Game night runbook for an online night:** "The server is down" now says what is true: there is no spare address for players who join online, the tool admin tries to bring the server back, and after about 30 minutes you play in Discord with real dice or end the night. New short sections cover greyed-out GM buttons, the "update available" banner, Foundry's setup screen and a paused game. The runbook names **Start session**, `/record start` (needs **Manage Server**) and `/record stop`, and the usage-limit line covers Pro as well as Free. Troubleshooting got matching rows. Danish twins updated.

### Process

- **A lane started in the main checkout is told to stop:** when the app cannot set up a lane's worktree and starts the session in the project folder, the start hook prints a line saying so. A coding lane must not branch, edit or commit there. The planner and read-only sessions may stay.
- **`/ready` no longer refuses at a full merge train:** when the merge train being full is the only thing the gate objects to, `/ready` writes the ready line and says the merge runner runs `live:roundtrip` and `--train-reset` first. Any other refusal still counts.

### CI

- **Stage 23 and 24 scenarios are required:** the cutover and rollback container scenarios of the Pi Compose stages are now a shard of ci.yml's `pi-container` matrix, so `ci-all-green` waits for them on every PR that touches a Pi input; the advisory `pi-images.yml` workflow no longer runs them (backlog `pi-images-required`).

### Player connector

- **A 404 in the helper extension says what to do:** the message now says the table's connector may be switched off and to tell the person who runs the tool, and only then points at the Endpoint setting. The extension's description also names handouts and play stats. The new version shows in the update notice at the next release.

### Discord bot

- **A recording recovered after a crash is usable by the notes run:** converting a session that has no `raw/session.json` now writes one from the track headers and the event log (tracks, user ids, names, start time, `stopReason: "recovered"`), so the consent step and the session notes accept it like a stopped session.
- **A forgotten recording stops by itself:** the recorder stops and converts after 20 minutes with nobody in the voice channel (`FOUNDRY_AI_REC_EMPTY_MINUTES`) and at 8 hours whatever happens (`FOUNDRY_AI_REC_MAX_HOURS`), and says why in the GM channel.
- **No audio when people were there:** a recording that ends with zero tracks although people were in the channel now sends the owner a DM and a line in the GM channel, and the folder gets an empty convert report so the pull and the unpulled-recordings DM see it.
- **`/record start` checks disk space:** below 2 GB free (`FOUNDRY_AI_REC_MIN_FREE_GB`) it refuses and says how much is free.
- **Other bots never get a track:** a music or dice bot speaking in the channel is skipped by the recorder.
- **Fix:** the recorder is built before the health timer starts, so a failed build leaves no timer behind.

## v0.35.0 (released 2026-12-03): tunnel and Syncthing ready as containers, a sturdier stage 5 and local time on the Pi

**Wire contracts:** additive only. `RenownState` (shared) gains the optional `available` and `systemVersion`, which `get-renown` returns and `plan-renown-change` refuses on when the world runs dnd5e 6.0.x; an older module leaves them out and counts as available. No tool, bridge handler, module id, socket channel or settings namespace changed.

### Tooling

- **Backlog items say how they run:** a new `- server: yes` line (beside `- pi: yes`) marks work that
  needs a live test server (A, B or C). `backlog.mjs set <id> server yes`, `add --server`, and `status`
  prints "Free by run kind: PC only, test server, Pi sitting" so a planner can size a wave of lanes.
- **`backlog.mjs move <id> --after <id> | --chapter <text>`:** triage and reordering through the tool, so a
  lane no longer needs a hand edit (a moved item loses its `captured` line).

### Tools

- **Factions and renown switch on only with dnd5e 6.1 (built dark):** `get-renown` and `plan-renown-change` now check the world's dnd5e version. On 6.0.x `get-renown` scans nothing and says renown needs 6.1 or newer, and `plan-renown-change` refuses with the same message instead of a misleading "Renown Scores is off". On 6.1.0 or newer nothing changes (faction actors, renown items, group renown). Backlog: dnd5e-61-features.

### Docs

- **The Pi sitting order for dnd5e 6.1.1 and PHB 3.0.0:** "The order on the Pi" now matches the Pi as it runs on Docker Compose:
  snapshot, stage 14 status and trial, PHB 3.0.0 through stage 25, the kit session, the decision or rollback, the switch, stage 22
  and stage 13, with what must not happen while a trial is open.

### Tests

- **Kit: the Obsidian mirror scenario uses the target server's vault:** `obsidian-mirror-live` read server A's vault when the kit ran on B and failed; it now takes `<Root>\obsidian` of the server picked by `FOUNDRY_TEST_SERVER` and refuses any other folder.

### Fixes

- **Lane kit plugin refreshed:** the plugin copy of the note-reader hint hook is rebuilt so the next plugin update reaches every PC.
- **Lane kit plugin skills refreshed:** the plugin copy of the pi-work skill is rebuilt so the next plugin update brings the current Pi order to every PC.
- **Pi: the container guard also watches the Discord bot container:** stage 32 added `discord-bot` to the containers it checks (a crash loop or failing health check for five minutes posts one line to #gm-bot, like the other four); with no bot container nothing is checked. Needs a stage 32 rerun on the Pi.
- **Pi: the tunnel container is watched:** the stage 32 container guard also checks the `tunnel` (cloudflared) container, so a crash loop or failing health check for five minutes posts one line to #gm-bot; with no tunnel container nothing is checked. `deployed-state` now checks the host cloudflared unit (and flags it running next to the tunnel container, one token and two connectors) and names the tunnel container's image tag. Needs a stage 32 rerun on the Pi.
- **Pi stages piped over ssh no longer lose their last lines:** `svc_exec` closes stdin for the command it runs, so a stage fed in with `ssh foundry-pi bash -s` keeps its own script. Before, `docker exec -i` read the rest of the stage (stage 27 stopped silently with exit 0, stage 30 lost its closing lines). A caller that feeds data in uses the new `svc_exec_stdin`. A container test pipes a stage and checks that every line after the call runs.
- **Pi stage 5-check-world provisioning survives a page reload:** the Assistant GM driver's provision step (and the script mode's module enable) now waits out a Foundry reload that lands in the middle of a step and runs the step again, instead of failing with "Execution context was destroyed". Other errors still fail at once. The Pi rerun of 5-check-world is still open (item `stage5-check-world-provision-navigation`).

### Orange Pi

- **The Discord bot container's health now asks the bot's status endpoint:** the health check calls `/status` on the port in `FOUNDRY_AI_BOT_STATUS_PORT` (the same value the bot and the dashboard's Recorder dot use). A bot that is running but whose endpoint does not answer now shows as unhealthy instead of healthy. With the port unset the check stays the old process check. Tests cover an answer, no answer and an unset or invalid port (pi-compose-bot-healthcheck).
- **Docs and the Pi soak read the bot container:** the Pi docs and the Discord bot README name the container (`docker logs`, stage 24 `MODE=bot-restart`, `MODE=bot-back`) with the unit as the way back, and a test shows the soak reports a `discord-bot` container restart next to the units (pi-compose-bot-readers).
- **cloudflared as a Compose service (not started yet):** `deploy/pi/compose.yml` has a `tunnel` service behind the `tunnel` profile, with the newest cloudflared release pinned by tag and multi-arch digest, host networking (no Cloudflare change), the existing root-only token file mounted read-only and read with `--token-file`, a hardened container (uid 0, all capabilities dropped, read-only root) and a `tunnel ready` healthcheck. The host unit still carries the tunnel and a rehearsal never starts the service; moving it is a later stage 24 item. An ARM64 container test (`container-test/tunnel-image.sh`, run in `pi-images.yml`) checks the real image, a missing token, `tunnel ready` and that the token shows in no output (pi-compose-cloudflared-service).
- **Stage 24 can move the Cloudflare tunnel into Compose:** `MODE=tunnel` pulls the pinned image first, stops and disables the cloudflared unit, switches the `tunnel` profile on and waits for a healthy container and `/ready` 200, and goes back to the unit by itself when it does not connect. `MODE=tunnel-restart`, `MODE=tunnel-back`, `MODE=rollback` (also restores the unit) and `MODE=status` cover the way out. Refuses with players online, a recording, a missing or malformed token or a failed pull, and prints no token. ARM64 container scenarios cover every mode, a cut-off run and the bot and tunnel profiles together. Nothing runs on the Pi yet (pi-compose-cloudflared-stage24).
- **The Pi stack's containers now keep the Pi's local time:** Foundry, the bridge, the dashboard, the Assistant GM and the Discord bot set `TZ` (`PI_TZ`, default `Europe/Copenhagen`, the Pi's zone) and mount `/etc/localtime` read-only. Before, they ran in UTC, so a recording started 08:31 CET was named `2026-12-03_0731-discord` instead of `0831`. `TZ` is what moves Node and Chromium (the image's `/etc/localtime` is a link named `Etc/UTC`, so the mount alone leaves them in UTC; checked on the pinned node image); the mount covers glibc tools. A compose test checks both on every service. The Pi picks it up on the next recreate of the containers (pi-compose-container-timezone).
- **No false crash loop for the Assistant GM container:** `deployed-state` treats a running gm-browser container whose last start fell in the nightly backup window (04:30 to 08:00 Pi time) as routine, whatever its restart count. A start at another time, or a container in the restarting state, still fails (Compose audit item 5).
- **Pi docs match the Docker stack:** no ported stage is described as refusing on a cut-over Pi any more, and stage 27 is no longer called unported (Compose audit item 8).
- **Syncthing as a Compose service (not started yet):** `deploy/pi/compose.yml` has a `syncthing` service behind the `syncthing` profile: `syncthing/syncthing:1.29.5` (the Pi's own version) pinned by tag and multi-arch digest, the unit's flags and home, the GUI on loopback only, only the home and vault folders mounted at the same paths, and a health check on `/rest/noauth/health`. The host unit still carries the sync and a rehearsal never starts the service; moving it is a later stage 24 item. Stage 23 now pulls the image by its pinned digest. An ARM64 container test (`container-test/syncthing-image.sh`, run in `pi-images.yml`) checks the real image, uid 988 under no-new-privileges, the health endpoint and that a recreated container keeps its device ID, folder and GUI address (pi-compose-syncthing-service).
- **The Syncthing stages work whether Syncthing is the host unit or a container:** stages 7, 20, 21, 31 and `sync-check.sh` reach Syncthing through one helper in `lib-stack.sh` (`st_use`, `st_cli`, `st_active`). On a Pi where Syncthing is still the unit nothing changes; once it runs as a Compose container the same stages talk to it through `docker exec`. Stage 7 on a container installs no package and writes no unit. Stages 20, 31 and `sync-check.sh` now need `lib-stack.sh` piped after `lib.sh` (the docs show the command). A test fails any stage that runs `syncthing cli` itself or names the Syncthing unit. This is only the stage side: the container and its cutover come in separate changes, so nothing runs differently on the Pi yet.
- **`lib.sh` split in two:** the Docker Compose helpers (`use_stack`, `svc_*`, `stack_*`) moved from `scripts/pi/remote/lib.sh` into `lib-stack.sh`, so both files stay under the 1000-line limit. The 21 stages that use them now run as `cat lib.sh lib-stack.sh <stage>.sh | ssh foundry-pi 'bash -s'` and stop with a clear message, before changing anything, when `lib-stack.sh` is missing from the pipe. Docs, the PowerShell senders, the container scenarios and the tests follow.
- **Pi lows sweep:** the findings logged by the reviews and the Compose audit are fixed, each with a container scenario. The nightly backup skips its unit loop when the stack runs as containers. Stage 30 copies the player table through the same helper as the other stages. Stage 5 restarts a running Assistant GM after a failed provisioning, and warns when the installed host driver is the one on a container build. Stages 11 and 14 refuse when the daemon is silent, and stage 14's rollback warns when the modules copy was changed in place. The crash guard resets a bad count and says "steady again" only after five calm minutes. `set-dashboard-access` reads back the access values from the container, and the board status script is checked against the heredoc in the deployed build. Test helpers and a few docs lines were tidied (stage 27 and 30 scenarios, fake docker `-i`, ENOENT-only skips).
- **Stage 14 rollback puts the modules back too:** the system trial keeps a copy of the module folders (hard links, no extra disk), and `MODE=rollback` restores the module set from before the trial: a module changed or removed by stage 25 comes back, one added during the trial moves aside, and what it replaced is kept in the rollback's archive. The bridge and `aitool-content` stay as they are. Stage 25's trial warning and the trial docs say so (Backlog `stage14-rollback-modules`).
- **Stage 23 keeps the dashboard hosts and the player vaults key on Compose:** it now also reads `DASHBOARD_ALLOWED_HOSTS` from `dashboard-access.env`, so a rebuilt or fresh `.env` no longer drops the Cloudflare hosts (the dashboard answered 421 for them), and it falls back to the `.env` player vaults folder when there is no systemd drop-in. `deployed-state` fails when a host in `dashboard-access.env` is missing from the dashboard container.
- **The backup alert names the right restart on Compose:** when `foundry.service` is not enabled (the Compose cutover disables it), the #gm-bot line says `docker start foundry-ai-tool-pi-foundry-1` instead of `systemctl start foundry.service`, which would have started a second Foundry on the same data folder.
- **Stage 5 reads its env files instead of sourcing them:** `assistant-gm.env` and `check-world.env` are read with the same key=value reader as the other stage env files, so an unquoted Compose-style value such as `ASSISTANT_GM_USER=Assistant GM` no longer kills the stage at provisioning. An empty user or password is refused before anything is stopped, and a failed provisioning after a `FORCE_WORLD=1` switch puts the previous world back in `options.json` and starts Foundry again. Backlog: stage5-check-world-env-unquoted.

## v0.34.0 (released 2026-12-02): the Pi on Docker Compose, an NPC on the table TV, combat mood and a safer pace for AI deletes

**Wire contracts:** additive only. One new bridge query, `foundry-mcp-bridge.setNpcOnStage`; three new tools (`set-npc-on-stage` and `get-secret-ledger` in Play, `draft-player-text` in Prep); new bridge control methods `drafts`, `ledger` and `whisper` (the dashboard needs a 0.34 bridge for the draft tray, the ledger and the whisper desk); new optional fields in the shared types (room setup, scene mood, token rings, prep digest, play queries) and new world settings. No tool removed or renamed; module id, socket channel and settings namespace are unchanged.

### Docs

- **Away game preflight:** `scripts/away/away-preflight.ps1` is a read-only check for the day before an in-person night away from home. It tests the game's address from the laptop's network, Discord, the TV screen, the browser and power, and prints a pack list. New GM guide "A night at someone else's place" in English and Danish, linked from the runbook (away-game-preflight).
- **Pi docs say Compose:** the after-session page (English and Danish), the Pi pages, REMOTE-ACCESS, SESSION-1-READY and the pi-work skill name the four containers and `docker logs` where they still said systemctl or journalctl, and the stack page says the Docker cut-over has happened (D-153).
- **Rebuild order ends on Compose:** the written rebuild of the Pi now continues after the restore with stage 23 and stage 24 `MODE=cutover`, then the stages the old Pi had run. The stage table in Part B lists every stage to 37. The rebuild drill still builds a Pi on units and now says so plainly in its report, in `check.sh` and in the docs: the move to Compose is not rehearsed in the container (pi-compose-rebuild-drill).

### Fixes

- **Backlog tool:** `backlog.mjs done <id> --no-pr --summary <text>` closes an item finished by a check or a live action with a line that says "done without a PR" instead of claiming a merged PR. `claim` now refuses only an item whose newest progress line says a PR merged, not any line with the word "fixed".
- **Build tool set budget 26,000:** the build set was at 24,999 of 25,000 characters, so rooms by grid squares and the practice room could not land. The budget is now 26,000 (the user's OK 2026-11-28).
- **Claude cannot apply a delete in the same breath as it plans it:** when Claude applies a destructive planned change, it is refused in the plan's first 10 seconds, so planning a delete and hearing "go ahead" no longer deletes at once; Claude has to show the plan and apply after the GM's next message. The dashboard and the Foundry windows are not held back. This is a speed bump, not proof of a human yes.
- **Conflict scout at claim time:** `backlog.mjs claim` now prints which open PRs and which merges of the last 24 hours touch the same files as the item (its `touches` line), names the hot files, and says go, wait for a PR, or split. `scripts/conflict-scout.mjs --files a,b` runs it on its own, and `--replay` checks it against the merge runner's conflict refusals.
- **Merge gate:** a later fix round on an Opus-list PR takes a Sonnet review when the PR's patch on Opus-list paths is unchanged since an Opus review that said Merge, or Merge after fixes with no finding on an Opus-list file, and no Opus veto on that patch (compared by content, so merges of main and rebases do not matter; no earlier Opus note keeps the Opus rule). `review-note.mjs` follows the same rule (D-152).
- **Rules and level-up guide pages:** the rules-question pages (GM, player and the connector prompt) now say to search with the English game term and answer in the player's language; the level-up pages say how to read a class the character does not have yet.
- **Tests:** a test covers a picture swapped while it was being read (`plan-actor-image`).
- **Session notes docs:** exit code 78 (scenes done, summary failed) is listed in the tool README, ROUTINE and the session-notes skill; the summary-failed message says when the next pass stops retrying; the skill's campaign step names the `--layers` requirement and agrees with the paste step on the go-ahead; the Racooze note mentions the 1.2.50 rehearsal.
- **Timed conditions no longer run short on a late confirm:** applying a timed condition or effect whose plan was made on an earlier turn is refused with "plan it again", instead of stamping the old round and turn.
- **MCP tools lows sweep:** a refusal that says something "cannot be turned off" is no longer counted as a switch-off in the tool call log; a diary refusal that comes from the session label says so; the handout press retry uses a fresh browser profile; the token ring tool hints at an old module when a look is asked and every ring is already on; the NPC and feature tool texts state their defaults; a stat block link name is escaped in campaign pages.
- **Planner and scout lows:** the planner's Kit line no longer prints "on undefined" for a run without a git sha. The conflict scout now matches globs in a `touches` line (`scripts/*.mjs`), its replay waits up to 2 minutes for `gh` and says so when `gh` gives no data, and `claimAdvice` has a test.
- **Handout press tries the next browser:** when Edge exits without writing the picture, the press now falls back to Chrome or Chromium instead of failing (`press-browser-skip`).
- **Tests that need a build skip when it is stale or missing:** the two MCP wrapper suites skip with a clear message when `dist/index.js` is missing or older than its source (outside CI; CI stays strict and fails instead), and the Pi `check_build_loads` test skips when any module it names is unbuilt, so a missing `discord-bot/dist` no longer fails a lane's checks.
- **Merge train activates Test Arena first:** the train worker now makes Test Arena the active, viewed scene before the live steps, or stops at once with one line naming it, so a scene another lane left inactive no longer turns the train red (Backlog: train-scene-precheck).
- **Main green again:** the lane skill word budget is raised from 1,889 to 1,925 so main CI passes; the proper trim is the backlog item `lane-skill-trim`.
- **Handout press waits for a relaunching browser:** Edge 158 and Chrome start themselves again and write the screenshot a few hundred milliseconds after the program started exits, so the press reported "The browser exited without writing the picture". It now waits (up to 10 s) for the picture to appear and stop growing.

### Admin

- **Ring look in `plan-token-rings`:** `look: "steel"` sets the table's ring look (steel ring,
  dark background, subject scale 0.8) in the same guarded plan as turning the ring on, for actors
  and for tokens already placed, and plans rings that are on without that look. Undo restores the
  old colours and scale. Tried on a copy of the Strahd world (I-093).

### Discord bot

- **Direct messages to Søren no longer vanish:** a text DM from anyone who is not sending a voice memo is forwarded to the owner by DM (sender, time, text, attachment names), and the sender gets one short Danish reply saying the message was passed on (at most once per sender per hour, never to bots). Owner voice memos work as before.
- **`/rule` lookup:** `/rule <words>` answers from the revealed pages by plain text search, no AI:
  a page whose title holds the words answers whole (`/rule house` gives the house rules), otherwise
  the lines that hold the words. Only pages revealed to everyone are searched, answers are cut at
  1800 characters, and a miss says to ask the GM. Book rules are not included (item
  discord-rule-cmd).
- **Voice memos into prep:** send the bot a voice message in a direct message and `node scripts/voice-memos.mjs` turns it, with the local speech to text and no paid service, into a dated note with the NPCs and places you named linked in `Prep/Voice memos` in the GM vault. Only the owner (or `DISCORD_MEMO_USER_IDS`) can send memos.

### Tests

- **ci-doctor agent:** `npm run ci:evidence -- <PR>` collects the failed checks, annotations and log
  tail of a red PR head into one file, and the read-only `ci-doctor` agent (Read, Grep, Glob only, so
  it cannot push or raise a baseline) names the cause and drafts a fix for the known kinds (PR #1358).
- **Faster CI:** the static checks, the script and hook tests and the Pi script checks now run as
  their own parallel jobs next to the build steps. The required check `build-test (Node 24)` keeps
  its name and turns green only when all four passed.
- **Test kit on dnd5e 6.1.1 + Player's Handbook 3.0.0:** the kit reads the new Rage damage key,
  explains a feature's saving throws from its Trait advancement (Slippery Mind), counts only a
  multiclass class's own choices, counts the fixed ability increase of a feat an origin's item
  choice took (Dwarven Fortitude on the Variant Human), counts a feature the added class brought as
  its own proficiency source (Implements of Mercy), allows the GM Actions tools in the scene group,
  no longer expects the player tools in `/api/tools`, and knows the bat Echolocation effect error
  and the swim upgrade effect of the 6.1 monsters pack (D-146). `KIT_ORIGINS_ONLY` runs one origin
  and a failed ability score check logs the picks. The captured Foundry shapes were recaptured on
  6.1.1 (class advancement scale and suggestions, background assignments, species configuration,
  chat message fields, Scene.Token and a new subclass sample); the two DDB Importer 7.6.2 console
  findings are on the expected list.
- **Lane kit plugin check:** `npm run plugin:check` no longer reports drift when only the tool-version prefix of the plugin version lags a release; the kit hash after the `+` alone decides, so the release PR stays clean.
- **CI lows sweep:** every job in every workflow now has `timeout-minutes`, and `workflow-pins.test.mjs` requires one; `npm run ci:health` also prints the last run of `mutation-core`, `pi-images` and `release`; the pre-commit formatter covers `.tsx`, `.mjs` and `.cjs` files too (the unused `format:check` script is removed); the test typecheck ratchet's `--update` refusal has a unit test.
- **Lows sweep (Tests):** the Pi soak player loop no longer tries the Scenes sidebar tab, which players do not have in Foundry 14. `green --quick` runs the session-notes pytest when `tools/session-notes` or `scripts/voice-stack.ps1` changed. `docs:tools --check` words its failure as "check failed (usually a stale page)", and a relative `TOOL_REFERENCE_DIR` now resolves from where the command runs. `backlog.mjs done --no-pr` refuses `--sha` and `--pi-run`. The session-notes outbox warns when a short Discord note is still over its cap. New tests cover `kit-run --demo-rehearsal`, a real `cutClip` cut (skipped without ffmpeg), the outbox Danish labels, GM note and preview, and the summary-failure gap and reset. The unused `installIsFresh` is gone.
- **Pi measurements:** `node scripts/test-kit/pi-measure.mjs --not-game-night` times the dashboard's read calls (prep digest, preflight, state, first load) against a Pi kit session and samples CPU per systemd unit over read-only ssh. Nothing is written or applied on the Pi (I-098; the first numbers are in the speed pass note).
- **Pi soak:** `kit-session.sh MODE=up SOAK_PLAYERS=5` makes the passwordless players `Kit Player 2` to `Kit Player 5` in the Pi's `strahd-kit`, and `MODE=down` removes them again. `node scripts/test-kit/pi-soak.mjs --not-game-night` then runs five headless players against the Pi for three hours, samples the Pi over read-only ssh and writes a pass or fail report against the I-098 bar. With `--writes` it also times a small plan, apply and undo and an NPC roll on `strahd-kit` only, through a guard of its own.
- **Handout press fit test:** removing its temp folder retries and ignores a leftover, so a browser still writing its profile (ENOTEMPTY or EBUSY on Windows) no longer fails the merge gate's drift check.
- **Token budget per PR:** a Stop hook (`.claude/hooks/budget.mjs`) keeps a running token total per session, counted like `npm run usage:week`, and prints "lane at 12.6 M of 18 M" once at 70% and once at 100%; the lane keeps working. `npm run token:budget` groups the totals by branch and PR into the vault note `Token budget.md` for the PM board.
- **Modules the old system refused stay off after a system update:** a kit world made on dnd5e 6.0.6 saved travel-pace 5.4.1 (needs dnd5e 6.1.0) as off, and nothing switched it on after the move to 6.1.1, so the `module-load` scenario failed ("Strahd modules not active: travel-pace"). `kit:run` now runs `kit init` after the world starts for any profile with modules; it enables what is still off, makes sure the three kit users and the bridge user exist (the same init the world got when it was made), and changes nothing else. Not a 6.1.1 problem in the module itself.

### Module

- **Combat mood:** a new switch, "AI Tool: Combat mood (writes)", off by default. With it on, a fight
  that starts on the scene you are viewing applies that scene's mood preset named "Combat"
  (darkness, light, weather, music), and the earlier look and music come back when the fight ends.
  A scene without a "Combat" preset is left alone. Each change shows in Changes with an Undo. The
  combat start and end events now carry the scene id. If the AI Tool restarts in the middle of a
  fight, undo the "Combat started" change by hand.
- **NPC on stage on the TV:** the Table user's screen shows the portrait and name of the NPC on stage (world setting `npcOnStage`, which holds only what the players may see). New bridge handler `setNpcOnStage` (recordless write, behind Allow Write Operations).
- **GM windows can pop out:** a new world setting "AI Tool: GM window pop-out" (off by default) shows Foundry's Detach button on the Combat, Party, Session, Scene and Loot windows, so one can move to its own browser window on a second screen or tablet. The window keeps updating while detached (PR #1361).
- **Rooms by grid squares:** `plan-room-setup` stairs, hazard and whisper take `squares` instead of `area`: grid labels like "C4 to H9, without E6 to F7" (letter column, number row, A1 at the map's top left). One Region with Foundry 14's grid shape covers exactly those squares, so an L-shaped room with a pillar is one Region, not two rectangles. Rectangle `area` plans work as before (Backlog `rooms-grid-squares`).
- **Run mode and Prep mode:** a new "Run / Prep mode" button in the AI Tool group of the scene controls hides the Items, Roll Tables, Cards, Macros and Compendium tabs and the hotbar on that computer only. A "Run mode: show all" button stays on screen to bring everything back. It is CSS only and a per-client setting, so nothing is changed or deleted on the server (Backlog `run-prep-mode`).

### Build

- **Antimagic fields in room setup (built dark):** on a world with dnd5e 6.1 or newer, `plan-room-setup` with `action: hazard` takes a new `kind: antimagic`. It plans a Region with dnd5e's Antimagic behavior (tokens inside get the Antimagic status). Confirm and undo work as for other hazards. On dnd5e 6.0 the kind is refused with a clear message (backlog item dnd5e-61-features, part 4).

### Tools

- **dnd5e 6.1 conditions (built dark):** on a world with dnd5e 6.1 or newer, `get-available-conditions` marks the effects the game puts on by itself (Antimagic, the encumbrance ones) as `automatic`, and carries `levels` (Exhaustion), `riders` (Unconscious brings Prone) and `exclusiveGroup` (the three covers); the "unknown condition" error then lists every known id, not the first 40. A dnd5e 6.0 world answers exactly as before (backlog item dnd5e-61-features, part 2).
- **dnd5e 6.1 damage options (built dark):** on a world with dnd5e 6.1 or newer, `plan-actor-change` damage takes `ignore` (skip only immunity, resistance, vulnerability, modification or threshold) and `downgrade` (damage types, or "all", where immunity counts as resistance and resistance as none), passed to dnd5e's own damage application. `ignoreResistance` still skips everything. On dnd5e 6.0 the two are refused with a clear message and nothing else changes (backlog item dnd5e-61-features, part 3).
- **`set-npc-on-stage` (Play set):** puts an NPC on the TV or takes it off, and logs the time and the NPC in the session log (`npc-on-stage`) so session notes can tell whose voice the GM's lines are. Player characters are refused.

### Orange Pi

- **The baseline leaves out the old PHB 2024 lineages once the Player's Handbook module is 3.0.0:**
  Actor Studio on the Pi lists the world player packs, which still held aitool-content's Drow, High
  Elf, Wood Elf, Forest Gnome, Rock Gnome, three Tiefling variants and the Open Hand subclass next
  to the module's own Elf, Gnome, Tiefling and Warrior of the Open Hand. `seven-books-baseline.js`
  skips an entry only with module version 3 or later and when the module pack holds its
  replacement, so a world on the older module copies them as before. The next baseline run removes
  copies made earlier and points journal pages that named such a copy back at the kept pack.
  Stage 22 needs a baseline run after the Pi switches to PHB 3.0.0.
- **Stage 14 trial is pinned to dnd5e 6.1.1:** `PIN_VERSION`, `PIN_URL` and `PIN_SHA256` now name the
  6.1.1 release (the Pi runs 6.0.6); the stage tests, the container scenarios and the trial docs follow
  (D-146). Nothing runs on the Pi until the trial is approved.
- **Pi lows sweep:** the deployed-state check no longer reads a slow gm-browser restart loop plus one nightly backup restart as routine (it counts the journal's restarts outside the backup window); `deployed-state.ps1` writes no UTF-8 byte order mark into the pipe and the Pi strips one, which ended in `#!/usr/bin/env: No such file or directory`; stage 36 `CHECK=1` warns when players are online; stage 26 drops its dashboard port warning (the bot defaults to port 3000 since v0.32); the soak guard treats a 4xx answer on apply as a refusal, not as possibly applied; the stage 6 scenario header lists 6b and the restart-and-stop variant of 8; the racooze-map-library wording in stage 37 and the licensed-content page is no longer out of date.
- **The Discord bot stages work once the bot is a Compose container (stages 8, 26 and `set-discord-token`):** until now they refused as soon as stage 24 `MODE=bot` had moved the bot, so a token or server change meant a hand-run stage 24. Now `set-discord-token` and stage 26 write the settings file as before, recreate the bot container (never the unit, so never two bots on one token), wait for the bot's own "Logged in as" line and, for stage 26, the "Registered /record" line from the container's log. A recreate is refused while a recording runs. Stage 26 `CHECK=1` also fails when the container was created with older settings than the file, and a rerun repairs that (a recreate that compose does not do, because the values did not change, is forced). Stage 8 on a bot container keeps the folders, the dietpi-backup exclusion, the settings file and the host copy (for `MODE=bot-back`) current, leaves the unit off and reads the container's login back. The game-night watch already reads the recorder through its status address (stage 24 `MODE=bot` writes it). The units path is unchanged and still tested.
- **A Pi check that keeps the Compose port from sliding back:** a new test fails when a stage script still refuses on a cut-over Pi (`refuse_when_cut_over`), or runs `systemctl`, `journalctl` or `enable_unit` on the Foundry, bridge, dashboard or gm-browser unit outside a units branch, so a new stage cannot quietly fall back to the old units. The stages still to port (3, 5's check world, 28) are the only exceptions, one file each with a reason and the Backlog item that removes it; the list can only shrink (`pi-compose-enforcement-test`).
- **Shared Compose helpers for the stage ports:** `lib.sh` gets `svc_recreate`, `svc_wait_healthy`, `svc_logs`, `svc_exec`, `svc_up_or_enable`, `svc_env_value` and `stack_env_apply`, each with a units path that runs the same `systemctl` or `journalctl` commands as before. The stage ports that follow (D-153) use them instead of their own docker code. No stage changes behaviour in this change. The pinned stage lists now live in `scripts/pi/stack-stages.txt`, and the one fake docker for container tests covers compose, health, exec and failure switches (backlog `pi-compose-foundation`).
- **GM scripts work on the Docker stack (`gm-script.sh`, stages 22 and 34):** since the 2026-11-25 cutover `gm-script.sh` refused to run, so the PHB 3.0.0 baseline (stage 22) and the map scale step (stage 34) had no way through. It now uses `use_stack` and the lib.sh `svc_` helpers: the Assistant GM container is stopped with `docker stop` before the script and started again afterwards, also after a failed script and a dropped ssh (a container that was not running stays stopped, nothing is recreated). The script still runs with the host Chromium in a transient systemd unit, so the dry-run marker, the sha256 check and the journal record are unchanged. A stop that does not take, a silent Docker daemon or a unit running next to the containers refuses before the script runs. The Pi run is a sitting (D-153).
- **`set-dashboard-access.sh` works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so the Cloudflare Access settings and the GM token could not be changed. It now uses `use_stack`: it writes `dashboard-access.env` as before, puts the allowed hosts into `deploy/pi/.env` too (compose's `environment:` wins over an env file), then recreates only the dashboard container (a restart would keep the old values) and waits for it to be healthy and for `/api/health`. The units path is unchanged. The token is still never printed except once on the terminal. The Pi run is a sitting (D-153).
- **Stage 11 (worlds) works on the Docker stack, and Plan B's way home is open again:** since the 2026-11-25 cutover stage 11 refused to run, so no world could be installed or replaced on the Pi, and the push-back after a game night on Plan B had no way home. It now uses `use_stack` and the lib.sh `svc_` helpers: Foundry and the Assistant GM browser are stopped as containers and read back as stopped before any world folder is touched (a Foundry that does not stop leaves every folder as it was), Foundry is started again, and the Assistant GM container is started again (the stage waits for the world join, not for the slow health check). The commands `push-world.ps1` and `push-back.ps1` print work unchanged on both stacks. The Pi run is a sitting (D-153).
- **Stage 12 (the Cloudflare tunnel) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so the tunnel could not be set up or changed. It now uses `use_stack`: the cloudflared service stays a host unit as before, and the Foundry restart for the public hostname (`FOUNDRY_PUBLIC_HOST`) is a `docker stop` and `docker start` of the existing Foundry container, never a recreate. A Foundry that cannot be stopped or does not stay up on the new options fails the run and `options.json` is put back. The refusal while a GM user has no password stays. Tested with the shared fake docker (nine scenarios). The Pi run is a sitting (D-153).
- **Stage 13 (player creation) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so Actor Studio's build and its world settings could not be set. It now uses `use_stack` and the lib.sh `svc_` helpers: Foundry and the Assistant GM browser are the two existing containers, stopped and started (never recreated), and a failed run puts options.json, the old module and both containers back. A Docker daemon that stops answering refuses the run before anything changes. On a Pi with systemd units it behaves as before. The Pi run is a sitting (D-153).
- **Stage 14 (the dnd5e system trial) works on the Docker stack:** since the 2026-11-25 cutover it refused every mode, so the dnd5e 6.1.1 trial had no way to run. `MODE=trial`, `switch`, `rollback` and `status` now use `use_stack` and the lib.sh `svc_` helpers: Foundry and the Assistant GM browser are the two existing containers, stopped and started (never recreated), and the dnd5e folder and world copies are swapped as before. A failed run puts the dnd5e folder, the world and both containers back, tested with a fake docker that fails at the stop and at the start. The pin is dnd5e 6.1.1 (zip sha256 `ee22dea3348eccd7169d3d311082a82b13b7f6ddca475d5725f3d76802dd933f`, the same as GitHub's digest). The Pi run is a sitting (D-153).
- **The hourly board report says Foundry is up on the Docker stack:** on a Pi where the stack runs as containers, `foundry.serviceActive` now comes from the Foundry container, not from `foundry.service` (which is off on purpose there). A failed leftover unit no longer shows as a problem while the container runs, and a stopped container shows as one. On a Pi with systemd units the report is unchanged.
- **Stage 19 (the join page look) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so the picture and description players see on the join page could not be changed. It now uses `use_stack` and the lib.sh `svc_` helpers: the Assistant GM browser and Foundry are stopped as containers and read back as stopped before world.json or the picture is touched (a Foundry that does not stop leaves the world as it was), then started again, and the Assistant GM start does not wait for its slow health check. A running kit session is recognised by the Kit GM container. The Pi run is a sitting (D-153).
- **Stage 25 (pinned modules) on Compose, and during a dnd5e trial:** the stage was already on `use_stack`; it now reads Foundry's log through `svc_logs` and names the foundry container or unit in its "not running" message from one place. While a dnd5e system trial is open (phase `trial`) it runs when Foundry launches the kit world, so PHB 3.0.0 can be installed on `strahd-kit` before the switch; with the campaign launched, or in any other trial phase, it is still refused. New sandbox scenarios on the shared fake docker (`stage25-stack-scenarios.sh`) run in Git Bash and in CI (pi-compose-stage-25).
- **Stage 27 (recorder status) works on the Docker stack:** since the 2026-11-25 cutover the dashboard's Recorder dot was off because its URL lived in a systemd drop-in the dashboard container never reads. `compose.yml` now passes `DASHBOARD_BOT_STATUS_URL` from `deploy/pi/.env` (stage 23 keeps it); stage 27 (`use_stack`) sets it and recreates only the dashboard container on a quiet Pi. The bot half follows whichever the bot is: a unit is restarted, a bot container gets the setting and the stage points to stage 24 `MODE=bot-restart`. `UNDO=1` and `DRY_RUN=1` work on both paths, with a new Compose test scenario (D-153). The Pi run is a sitting.
- **Stage 28 (GM watchdog) retired:** the page watchdog lives in the driver, which the `gm-browser` image carries, so stage 5 rebuilds it with every release and the stage that swapped the driver file on a units Pi is gone. The driver tests moved to `assistant-gm-watchdog.test.mjs` (Compose port audit; D-153).
- **Installing a new Foundry build works on the Docker stack:** stage 3 now stops the Foundry container, swaps the program folder, starts the container again and waits for it to be healthy, and puts the old program back when Foundry does not come up. It no longer refuses on a Pi that runs as containers, never turns `foundry.service` on there, and needs no host Node. On a Pi with systemd units the stage is unchanged.
- **Stage 30 (player connector) works on the Docker stack:** since the 2026-11-25 cutover `/mcp/player` answered 404 because the setting lived in a systemd drop-in the containers never read. `compose.yml` now gives the bridge and the dashboard `player-connector.env`; stage 30 (`use_stack`) copies the table where the containers can read it, puts the allowed hosts into `deploy/pi/.env`, and recreates only those two containers on a quiet Pi. `CHECK=1`, `UNDO=1` and `DRY_RUN=1` work on both paths, with a new Compose test scenario (D-153). The Pi run is a sitting.
- **Stage 32 (crash guard) covers the containers:** after the Docker cutover the four guarded units are disabled, so a container restarting in a loop or unhealthy posted no alert and `CHECK=1` passed silently. When a container of the live project exists, the stage now also installs a small host timer (`foundry-ai-tool-container-guard`, every minute, read-only `docker inspect`, no new daemon): five bad minutes in a row (restarting, a rising restart count, or an unhealthy health check) post the same kind of #gm-bot line as the units path, and the first good minute posts "steady again". A container stopped on purpose is not bad. `CHECK=1` on a cut-over Pi fails when the guard is missing, not yet run, or a container is bad now; the backup, clock and units parts are unchanged. New sandbox scenarios on the shared fake docker (`stage32-stack-scenarios.sh`); the fake docker learns `RestartCount` (pi-compose-stage-32).
- **Stage 5's check world works after the Docker cutover:** `5-check-world.sh` used to refuse on a cut-over Pi, which matters on a rebuild. It now drives Foundry and the Assistant GM browser through the shared `svc_*` helpers: the Foundry container is stopped and started once when options.json changes, the Assistant GM container is stopped around provisioning and brought up again through compose, and the join and bridge connection are read from `docker logs`. Bridge and dashboard are never touched. The systemd path runs the same commands as before. New sandbox scenarios on the shared fake docker (`stage5-check-world-scenarios.sh`) cover both paths (pi-compose-stage-5-check-world).
- **Stage 7 (the vault) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so the vault settings could not be changed. It now uses `use_stack`: a changed `bridge.env` or `dashboard.env` recreates only the bridge or the dashboard container (never Foundry or the Assistant GM), after the quiet check, which now comes before either file is written (a refused run leaves the Pi as it was), and an `OPEN_BASE` that compose would mangle is refused. Syncthing stays a host unit, and the units path is unchanged. Tested with the shared fake docker (seven scenarios, also the units path). The Pi run is a sitting (D-153).
- **The Discord recorder bot can run as a container:** the bot is now a fifth compose service behind the `discord-bot`
  profile. Stage 24 `MODE=bot` moves it from its systemd unit into the stack (snapshot, no recording running, rolls back to
  the unit by itself if it does not log in), `MODE=bot-restart` recreates it after a token change, `MODE=bot-back` puts only the
  bot back on its unit, and `MODE=rollback` brings the whole stack back to units. CI checks the image on ARM64 without a token: the voice libraries load, UDP works and a test
  recording converts into the recordings folder. Nothing changes on the Pi until the switch is run.
- **Stage guard lists, one file per stage:** the pinned Compose-port lists moved from the shared `scripts/pi/stack-stages.txt` into `scripts/pi/stack-stages.d/<stage>.txt`, so parallel stage-port PRs each edit only their own file and stop conflicting. The guard test and the container scenario read the folder and see the same data as before (backlog `pi-guard-per-stage`).
- **Pi soak measures Foundry CPU on the container stack:** the soak's Foundry CPU bar now reads the `foundry` compose container's cgroup (and reports container restarts); the `foundry.service` unit is only the fallback on the old systemd stack. The first soak on containers showed the bar as "not measured" (pi-soak-cpu-sampler).

### Dashboard

- **Draft tray:** read-aloud, NPC lines, letters and recaps that Claude drafts for players now wait
  in a GM-only tray in the Prep drawer. Edit, publish to chat (to everyone or as a whisper) or
  discard; the secret-terms check runs when the draft is made and again on publish, and a flagged
  draft asks for a confirm. Claude gets one new Prep tool, `draft-player-text`, and cannot publish
  (I-069).
- **Live keys:** on the live strip (the dashboard, `/gm` and the live screen) N is next turn, U undo, D jumps to the damage amount, R asks the party to roll and H shows the next handout. `?` opens a key sheet. A key presses the strip's own button, so Undo and handouts still ask first and a button that is off stays off; no key fires while typing, with Ctrl, Alt or Meta held, or while a dialog or menu is open (item live-keys).
- **Small fixes on My character and the draft tray:** the Claude connector address box is now wide
  enough to read, Channel Divinity subclass options no longer get the base feature's note, a closed
  table no longer drops My character's usage counts (the page keeps them and sends them later), a
  keyed player the world list has not seen still counts, and the draft tray forgets an edit's
  Send to pick after Cancel or Save.
- **"On my turn" shows movement and slots left:** the card on My character now has a Movement group taken from the sheet's speed, and leveled spells show how many slots are left.
- **NPC on stage:** a card on the live screen puts the NPC the GM speaks as on the table TV. Search an NPC or tap one from the fight; "The players know the name" shows the name, otherwise the TV shows a "?" under the portrait. Off stage clears it.
- **Who knows what and the whisper desk:** a GM-only ledger of who has heard which secret (Prep
  drawer, plus a "Mark who knows" chip on every page in the read-aloud drawer), and a **Whisper**
  box on the live strip that sends one line to one player as a Foundry whisper and, when linked, a
  private Discord message (dropped if the bot has not sent it within an hour), and records it in
  the ledger. Claude reads the ledger with the new
  `get-secret-ledger` tool (Play); it never writes it. The ledger lives in the GM-only vault and
  never reaches the player page or the TV (item `secret-ledger-whispers`).
- **Monster attacks that are feats show on the live strip:** 2025-style Monster Manual creatures (Adult Black Dragon: Rend) keep their attacks as feat items, so the strip said "no attacks on its sheet". The strip now lists weapons and feats that have an attack activity. The module's item search marks such feats `hasAttack` (needs the module update on the Pi; an older module shows weapons only).
- **Tool permissions:** the GM can set each AI tool, or a whole tool set, to Allow, Ask me first or
  Deny (Advanced, Tool permissions). A tool on Ask is refused once and shows as a card; Allow once
  lets Claude's next try through. Only Claude's own calls are checked: the dashboard's buttons and
  the player set are not. Everything stays on Allow until changed. There is no spend meter
  (I-077).

### Prep

- **Encounter afterglow:** every fight now records what it was planned to be (foe XP against the party's low, moderate and high budget; friendly and neutral tokens are not counted as foes), and `get-play-stats` gets a `fights` section: per fight the planned size, rounds, HP lost as a share of the party's max, spell slots spent, downs, and whether the cost landed in its band (low 5 to 20%, moderate 20 to 40%, high 40 to 70%). From the last ten finished fights (at least three) it works out a party toughness factor. `suggest-balanced-encounter` takes it as a new `toughness` input and scales the XP budget, and so the suggested CRs, by it (Backlog `encounter-afterglow`).

### Players

- **Keepsake ledgers:** a player can pick a keepsake for their character on `/me` ("My keepsakes"): a book of the names of those who went down, a purse of coin won and lost, or a count of one kind of event. Each fills itself from the public play log, shows only what the whole table has seen, and is written to the player's vault as `My keepsakes.md`. It needs the player vaults to be on. A count of long rests waits for the module to log rests (item `keepsake-ledgers`).

### Process

- **Lane skill trimmed:** the lane skill is back under 1,889 words (1,836 now), merging lines that repeat CLAUDE.md and cutting filler; the planner skill's budget line is 1,889 again (lane-skill-trim).
- **Leaner lane start:** the nine repo skill descriptions are shorter, so every session starts with about 800 fewer tokens.

### Session notes

- **Moment of the night:** after a notes run with the layers, Claude picks one moment of the night by itself (no vote) from the scene notes and, when saved, the Foundry chat log. The player recap draft ends with it, in Danish and English: a sentence, a one-line reason and a timestamp link into the transcript. It reaches the Discord text through the existing recap item and is sent only with the usual per-note OK. One extra subscription call, no paid API.
- **Table agenda that carries over:** every "Proposed, not settled" and "Open at the table" line of a
  session's Table page becomes an agenda item with a status (open, settled, dropped) and the session it
  came from, kept in `table-agenda.json` in the sessions folder. A later session's House rules line that
  answers an open item marks it settled with a link to that moment. Each notes run writes
  `agenda.<lang>.md` ("Settle at the start"), `session-notes agenda --settle|--drop|--reopen <id>` sets a
  status by hand, and `get-prep-digest` shows the open items as `agenda` (backlog `table-agenda`).

### Tooling

- **New-tool hook:** a PostToolUse hook prints the steps a new MCP tool still needs (one `set`, live sweep step or recorded skip, tool reference pages and count tests, write gate) when an edit adds a name to a tool module's `tools` map, and stays silent otherwise.
- **Note-reader agent and hint:** a Haiku `note-reader` agent answers questions about a long vault
  note in 15 lines with quoted lines, and a Read hook points a lane at it once per file when it
  reads a whole vault note over 300 lines (such as `Backlog.md`). It only adds a hint and never
  blocks a read.

### Process and tooling

- **Lane kit plugin refreshed:** the plugin now carries the current kit (new agents `ci-doctor` and `note-reader`, the budget and note-reader hooks, updated lane skills), so the next `plugin update` brings it to every PC.

### Build tools

- **Practice room for new players:** `plan-room-setup` with `action: practice` makes a generic training
  scene, a training dummy, one practice hero per player (owned by that player, with a sword attack and
  a cantrip), a step list journal (English and Danish pages) and a begun combat in one plan; Undo removes all of it until someone has played in the room (then the GM deletes it by hand). New
  player guide page "The practice room" in English and Danish (idea 2.14).

### Modules

- **Racooze Map Library is back on the Strahd module list as optional:** the Pi world runs it for the Castle Ravenloft floors (castle-lane-2); the all-modules kit profile and the module skill page follow.

### Dev tooling

- **A refused PR wakes its lane:** the merge runner writes its refusal line as one comment on the
  PR (once per head), and lanes bind the PR and turn the app's PR monitor on right after opening
  it, so a lane can fix a refusal while its cache is warm.
- **Baseline and tool pages merge themselves:** git merge drivers (`scripts/merge-drivers`,
  registered by `npm ci`) merge `scripts/line-baseline.json` entry by entry and keep the
  branch's generated tool pages, so merging main into a branch no longer stops on them (GitHub's own conflict flag still shows until main is merged in).

## v0.33.0 (released 2026-11-24): player notes by post, a quieter dashboard and the new MCP protocol era

**Wire contracts:** additive only. The stdio MCP server now also answers 2026-07-28 clients (`server/discover`, per-request `_meta`, `ttlMs` and `cacheScope` on `tools/list` and `prompts/list`) next to 2025-11-25 clients. The bridge queries are now typed in the shared contract with no wire name or field changes. No tool added or removed; module id, socket channel and settings namespace are unchanged.

### Module

- **Character, effect, event and item queries of the Play set are typed:** token details, the
  condition list, item use, character resources, active effects, recent events and spent actions
  now have a request and reply type in the shared bridge contract, the module registers them
  through the typed `on`, and the server's saving throw, NPC activity and rest tools send their
  queries through the typed client. No wire name or field changes.
- **Combat, chat, rolls, scene and music queries are typed:** the 25 bridge queries behind the
  combat tracker, saves, rests, NPC activities, chat, roll requests, scenes, token positions,
  targets, music, party, renown and the live, combat and scene plans now have a request and reply
  type in the shared bridge contract, and the module registers them through the typed `on`. No
  wire name or field changes.

### Dashboard

- **Fewer background reads:** the dashboard read Foundry about 85,000 times a day. Module errors are now read every 15 s (was 6 s) and handouts every 15 s (was 5 s; a reveal made in the dashboard still reads at once). While Foundry is unreachable only one read keeps probing, and the rest resume the moment it answers. The 4,100 weekly read errors were Foundry being offline (the nightly 04:30 backup restart and deploys), not a bug (`dashboard-poll-errors`).

### Orange Pi

- **The Assistant GM's nightly restart no longer warns (systemd):** the 04:30 backup stops Foundry, the Assistant GM leaves
  the game and systemd starts it again 15 seconds later, so its restart count grows by one a night. `deployed-state` now
  reads that as routine when the unit's last start fell between 04:30 and 08:00; a restart at any other time still warns, and
  five still fail. A unit the crash guard has stopped (failed state) now fails for every unit, the Assistant GM included.
  The Docker side keeps the old rule until the cutover sitting (`gm-browser-restarts`).
- **The rebuild drill runs more of a real rebuild:** after stage 8 it now also runs stages 10, 16, 20, 21, 27,
  29, 30, 31, 32, 33 and 35 in the container, its service starter applies the drop-ins those stages write, and
  the doc lists the stages it cannot run and why. Rerun on v0.32.0 with the 2026-11-24 backup (3.9 GiB): all
  checks passed in 747 s.

### MCP server

- **MCP SDK v2 spike:** the stdio server runs on `@modelcontextprotocol/server` 2.4.0 through `serveStdio`, which serves 2025-11-25 clients (`initialize`) and 2026-07-28 clients (`server/discover`, per-request `_meta`) from one factory. `tools/list` and `prompts/list` carry `ttlMs` and `cacheScope` for the new era only. The v1 SDK stays as a dev dependency for the old-client test; the single-file bundle still builds (probed by hand, not in CI). The wrapper now exits when stdin closes or the transport closes on its own, and logs `serveStdio` errors.

### Session notes

- **Notes to the players:** `session-notes outbox` builds a "Your character" note per player character and per language (that character's story without GM-only content, plus the player's own to-dos from the Table page), and the player recap and Table page, each in a Discord form (no links or timestamps, split under 2000 characters), a Foundry journal form and an Obsidian page form. Every note stays a draft until it is approved one by one; `outbox preview` is a dry run that shows what would go to each recipient.
- **Discord sender:** `packages/discord-bot/announce/send-notes.mjs` sends approved notes only, as a DM from the bot to each player and as one post per recap and Table page to the session notes channel (`DISCORD_SESSION_NOTES_CHANNEL_ID`). A part that went out and was saved is not sent again (a part whose answer was lost may repeat); `--dry-run` sends nothing.
- **Pasted Discord to the campaign pages:** the session-notes skill now covers a pasted Discord message or
  screenshot: a campaign merge plan labelled "Discord, pasted" with the date under the same rules as
  `session_notes campaign` (a hint for play, a ruling only as "Proposed (Danni confirms)", names nobody
  confirmed held, append only). The skill also documents `session_notes campaign` and the step that saves
  `chat-log.json` and `foundry-facts.json` into the session folder (paste-to-pages).
- **Player notes have one fixed structure:** with `outbox build --ai`, each player's note opens with
  the first session's date, then "You so far", real hook questions and at most three to-dos that
  each quote the Table line they come from. The Table page is rewritten as Agreed, Danni's call,
  Open and Logistics, without gossip. English is written once and Danish is translated from it.
  The Discord version of a player note is capped at 900 characters.

### Fixes

- **Lane kit plugin refreshed:** the plugin copy of the session-notes skill and the plugin version now match the repo again, so the next plugin update on every PC picks up the newer notes steps.
- **Unused exports swept:** about 190 exports in the MCP server and the Foundry module that nothing imported are now private or removed, and the unused-code baseline dropped from 640 to 446. No behavior change.

### Voice and session notes

- **`session.ps1 -Server B|C`:** the manual notes command can publish to a test server other than A
  (take that server's lock first), so a notes rehearsal no longer waits on another lane's server.
- **Characters note with a tagged roster:** a roster entry like `Barnon (David)` now also matches the
  character name `Barnon` or the player name `David`, so the characters note is no longer rejected
  forever when the model writes the short name (a session 0 recording stayed "incomplete").

### Docs

- **Strahd kit scenario:** the 14 map pins that named missing journals were repointed in the live world (strahd-dangling-pins). The strahd-barovia scenario now allows no dangling pin and accepts five GM prep journals as pin targets.

## v0.32.0 (released 2026-11-24): campaign journals, character diaries, a backstory buddy and a leaner tool

**Wire contracts:** additive for the tools. New tools `plan-campaign-merge` (Prep set) and `plan-character-diaries` (Play set), new fields in a few replies (`placedTotal`, `notePartWritten`), a new player route `POST /api/me/usage` for the My character counts, a new control-port action `session_notes` `report`, and the tool list change notice `tools/list_changed`. Seven bridge handlers with no caller were removed (the kebab-case names stay). Module id, socket channel and settings namespace are unchanged.

### Obsidian

- **Atlas rebuilt only when the mirror changed:** an export with no mirror write, move or trash
  since the last Atlas build no longer scans the whole vault, so event-only renders stay cheap on
  a big world (atlas-scan-throttle). A build is redone after 10 minutes at most, so a note moved
  or edited in Obsidian reaches the Atlas by then.
- **The mirror ignores Syncthing conflict copies:** a `note.sync-conflict-<date>-<id>.md` in the campaign folder is no longer read as a mirror note (before, an unedited copy could win over the edited original). The copies are listed in `_status.md` under "Sync conflict copies (safe to delete)" (backlog `mirror-skip-sync-conflict`).
- **The mirror times itself:** the log line "Obsidian mirror updated" now carries `cycleMs` and `reconcileMs`, and `_status.md` says how long the last full check took (comparing the vault with Foundry) and how long its whole cycle took. The status note changes only at a full check (about every 10 minutes, or after a settings change), so it is one small rewrite per check and nothing per cycle. This is the measuring half of the timed first sync on the Pi.
- **Stage 33 follows stage 5:** the Pi deploy steps now list stage 33 right after stage 5, and stage 5 ends with stage 33's read-only check as a warning line when the GM vault's plugin is behind the build. The plugin shows "Restart Obsidian" in the status bar when the synced manifest is newer than the running version.

### Fixes

- **Backstory buddy in the release:** `foundry-backstory-buddy.zip` is now built by the release workflow, listed in `SHA256SUMS.txt` and attached to each release, and the player guide links it.
- **Board PRs now show for the planner:** `backlog.mjs status --planner` lists the PM board repo's open PRs with CI and the verdict of their `board-<n>-review.md` note, and the lane skill says how a board PR gets merged (the planner merges it after CI `test` is green and a note for the head says Merge; the merge runner only handles tool-repo PRs).
- **A direct write that gets no answer now says so honestly:** every direct write (chat message, combat turn, item use and the rest) waits 30 s instead of 10 s for Foundry, and a lost answer reads "no answer from Foundry in 30 s. The change may or may not have happened: check the chat log or the change list before trying again", so Claude no longer retries blindly and double-posts. One helper covers every route, the dashboard buttons included.
- **Weekly docs link check green again:** lychee skips the two wiki landing pages, whose links are
  site paths it cannot resolve, and the wiki workflow installs Storybook on Node 24 so the lockfile
  matches. The install failed on Node 22, which left `/storybook/` returning 404 (Backlog
  `docs-links-weekly-red`).
- **`npm run docs:tools -- --check`:** exits non-zero when a generated tool reference page is stale and writes nothing (also `npm run docs:tools:check`). The unit step of CI and `npm run green` already ran the same comparison through the mcp-server test, so no new CI step is added.
- **The merge gate no longer calls a slow PC "drift":** when a drift guard fails only on Vitest test timeouts, it is rerun once, and a second timeout is reported as "gate timeout, not drift" and treated by the merge runner as transient (backlog `drift-timeout-retry`).
- **Installer build:** the Windows installer build now unpacks its Node.js zip with Windows' own `tar.exe` instead of `Expand-Archive`, which failed on the release runner (the v0.31.0 release build stopped at "Failed to extract Node.js").
- **The old LiveKit voice stack is removed:** `tools/livekit` (server, egress, recorder) and the `livekit` and `tls` profiles of `voice-stack.ps1` are gone, together with their CI steps and the recorder's dependency check. Game nights are recorded by the Discord bot; `voice-stack.ps1 transcribe` and `names` work as before, and the transcriber still reads a LiveKit-named recording folder if you have one. Git history keeps the old files.
- **A slow remote GM call says it may have landed:** a connector tool call (`/mcp/<set>`) still running after about 90 seconds now answers with a note that it may still land and should not be repeated, instead of Claude seeing a bare Cloudflare 524 at 100 seconds (backlog `lows-cogm-2026-11-21`).
- **Player portrait upload logs a failed placed-token change:** the log now carries a warning that names the character (backlog `lows-cogm-2026-11-21`).
- **Tool errors are errors:** a wrong or missing parameter on chat, rolls, saving throws, rests, initiative, distance and the module manifest now comes back as a real tool error, so Claude and the call log see it as a failure instead of a successful answer (backlog `lows-mcp-tools-2026-11-21`).
- **Claude is told when the tool list changes:** after the bridge restarts on another build or with other switches, the connector sends `tools/list_changed` so the new list shows without restarting Claude. The connector's reconnect is now single-flight, and a call to a hung bridge ends after 10 minutes.
- **Timed conditions:** exhaustion with `ends` says to leave `ends` out (not `rounds`); a fight that has not started says so instead of "not in the fight"; the start stamp comes from the same fight as the turn holder; the plan line says the timer counts from now, so plan again if the turn moves first.
- **Process lows sweep:** the planner-wake watcher is gone (no standing planner, D-141); `readUpstreamBacklog` now lives in `scripts/backlog-items.mjs`. `backlog.mjs add` and `set` refuse a `--board` value that is not an area in Board.md. The Cloudflare drift check compares undescribed Transform Rules in order instead of reporting them as listed twice, and its coverage test also checks the returned sections and the tunnel names. A timed-out Previously On render frees the GPU lock even when `taskkill` cannot start.
- **Done lines without a board:** `backlog.mjs done` writes `Unsorted` when an item has no `board:` line instead of copying its free-text `area:` into the done list.
- The planner status "Kit" line shows the latest finished kit run, whoever started it, with its age,
  failing scenario ids and a later skip; it has no missing-nightly or stale warning. `last-run.json`
  keeps a `lastNightlyRun` entry next to `last` and `lastRun`.
- **Planner status Kit line:** `backlog.mjs status --planner` now prints a plain "Kit:" line with the latest kit run and its age. The "NO NIGHTLY RUN RECORDED" and STALE warnings are gone, since no scheduled nightly runs are expected.
- **Plan B push-back says what it leaves behind:** `push-back.ps1` now ends by telling that the bridge vault (the night's Undo list and session log) is not carried back, that `stop.ps1 -Clean` deletes it, and the PC-side copy command; PLAN-B.md says the same (item planb-vault-back).
- **Web-address player connector opens the helper guide first:** the `/mcp/player` initialize instructions and the `get-player-skill-guide` description now say to call the guide first, with no arguments, and follow it (a skill that names a stubRevision passes it instead), so a chat with no skill installed still opens it before the first answer. The Desktop extension keeps its own guide.
- **Recorder converts a crashed half on a later pass:** the bot now looks for unconverted recordings again every 15 minutes, so a crash followed by a restart within the 10 minute guard is converted on a later pass and the owner gets the recover message (recorder-recover-retry).
- **A dead merge runner is noticed:** the merge runner writes a heartbeat every minute, and
  `backlog.mjs status --planner` and the session start hook say so when the runner is gone, its
  heartbeat is over 15 minutes old, or it stopped on a red main. The scheduled task now repeats every
  10 minutes, so a killed runner, or one that stopped on a red main, starts again by itself (a repeated
  identical stop posts to Discord only once; a stop that needs a person, such as a killed gate, is not
  restarted until its heartbeat file is deleted). Re-register it once with
  `pwsh scripts/register-merge-runner.ps1` to get the repeat.
- **Claude waits for your yes before applying a plan:** the apply tool now says plainly that asking for a change is not a yes, so Claude shows the plan and asks before it applies (tool eval: Sonnet 25/36 to 36/36 on the hard gates).
- **Tool eval covers 33 cases:** eleven new cases for the handout press, read-aloud, renown, macro, omens, actor image and character creation tools.
- **Transcription and the Previously on voice take the GPU lock:** `voice-stack.ps1 transcribe` and the dashboard's Previously on narration hold the GPU lock while they run and release it afterwards, also on failure. If another GPU job holds it, they stop with a plain message naming the holder instead of starting on top of it.
- **Merge runner waits before the "no ready line" post:** the #pr-log notice for a PR with green CI and a Merge note but no ready line now appears only after the PR has stayed that way for 15 minutes, so lanes that write the ready line a few minutes after the note no longer trigger it. `status --planner` still shows it at once.
- **Voice images rebuild when they are older than the code:** the transcriber and session-pipeline images now carry a hash of their source folder. `voice-stack.ps1 transcribe` compares it with the checkout and rebuilds a stale image before the job (or stops with one line under `-NoRebuild`), so a recording is never transcribed with an old model default again.
- **Who tab counts real use:** the who-uses-what report now separates calls people made through Claude from the GM dashboard's own refreshes, and groups failed calls by cause (Foundry-down windows such as the nightly backup versus real failures). Old report fields stay (item `who-tab-polls-and-causes`).
- **Two GM PCs no longer look like one:** the who-uses-what report shows each Windows client install on its own line with its automatic-update switch (on, off, or unknown), and hides an old sighting without an install id once the same PC reports one. This one PR also fixes the logged low about merged GM rows.
- **The player helper guide follows the table:** `get-helper-guide` in the player extension now asks the table for its current guide first and uses the bundled copy only when the table does not answer, so the guide no longer goes stale against the table's tool list. The bundled instructions no longer say the tool list is closed (backlog `wrapper-guide-from-table`).

### Orange Pi

- **A missed nightly backup posts to #gm-bot:** stage 32 adds an `OnFailure=` drop-in to the nightly restic backup unit, so a night that fails or is skipped (players still online, disk space critical) posts one line to #gm-bot the same morning, with the commands to look and to run it when it is quiet. Rerun stage 32 after stage 6 on a Pi that has not got the unit yet (backlog `backup-miss-alert`).
- **DDB Importer is dropped:** it leaves the Strahd module list, the `modules-all` kit profile and the expected-findings list, and its module page says drop. The new stage 36 switches it off in the live world (files stay, nothing is deleted; `UNDO=1` switches it back on). The troubleshooting page no longer lists the D&D Beyond import symptom (backlog `drop-ddb-importer`).
- **Game-night check names open passwords:** `CHECK=1` on stage 29 now also reports, read-only and by name, "no administrator password" and every Gamemaster or Assistant GM without a password in any world, and exits 1 on either (it needs `lib-gm-passwords.sh` in the pipe). Container scenarios cover clean, GM without a password, no administrator password and a missing helper.
- **Pi lows sweep:** stage 20 now reports the size and oldest file of the GM vault `.trash`; the Discord bot reads the live dashboard (port 3000) by default; the join-page veil worker releases the unread origin body after a rewrite.
- **Pi lows sweep (nothing deployed yet, a stage run carries it):** stage 5's end-of-run stage 33 check tells "not in step" apart from "could not run" and keeps its output in a variable instead of a fixed `/tmp` file; its pre-swap quiet check compares the new build's compose config; `svc_active` returns 2 when the Docker daemon is silent and stage 21 reads that as running; stage 29 `CHECK=1` with a stopped watch unit still reads the passwords; the seven-books baseline dry run lists links to superseded 2014 species apart from links that were already dead; Plan B's vault copy command carries the time. The cutover guard test pins the verbs stage files may use with `stack_compose` and the deployed-files test covers every install form. Docs: the backup alert text in the watch page, the way back one tool build, and the start-over example for the training world.
- **A release, module update, world switch or kit run works with the stack in containers:** stage 5, stage 21, stage 25,
  `switch-world` and `kit-session` no longer refuse after the Docker cutover. They stop and start the existing containers,
  stage 5 builds the images before it stops anything and recreates only the containers that changed, and stage 21 keeps the
  player vault switch in `deploy/pi/.env` (D-149; Backlog `pi-compose-day-two`). Systemd Pis behave as before.
- **The deployed-state check compares every stage-installed file:** `deploy/pi/deployed-state.ps1` now hashes each file a stage copies from the repo (the Assistant GM driver, the world and player-creation drivers, the kit session driver, the game-night watcher, who-uses-what; listed in `deploy/pi/stage-files.txt`) against the copy the newest release would write, and prints one warning per file that matches neither the release nor main, naming the stage to rerun (a file that matches main is reported as ahead of the release, not behind). The hourly stage 16 report adds `deployed.stageFilesDiffer` and `deployed.differingStageFiles` (file names only; it can only compare with the deployed build), so the board Pi card can show "N stage files differ" once the board reads them; rerun stage 16 after the next release (backlog `pi-deployed-file-hashes`).
- **OS updates visible on the board:** stage 16's hourly report now also sends how many packages are
  upgradable, whether a reboot is pending and whether `/lib/modules` matches the running kernel, so
  a half-finished kernel update shows on the Pi card before it bites (pi-os-updates-visible).
  Counts and flags only. Takes effect when stage 16 is next deployed.
- **Set a world switch on the Pi without a world bundle:** the new stage 37 joins the running world as the GM and sets only the named switches (default `item-piles.enableTrading`), so the trading line no longer needs `push-world.ps1`, which refuses the PC copy of the campaign world. `CHECK=1` reads, `APPLY=1` sets after a snapshot; nothing else is touched (backlog `stage11-clean-world-route`).
- **Who uses what goes to the board, not to the vault (stage 35):** the Pi's usage reading is now POSTed to the PM board's `/api/who-uses-what` with the same Cloudflare Access token as the hourly health report (stage 16), instead of being pushed to the vault repo with a deploy key. The Pi holds no key to the vault any more; a real run of stage 35 removes the old key and clone folder. The board needs its matching endpoint before the first reading is accepted (`stage35-board-endpoint`, D-149).
- **The nightly backup is tested in the ARM64 container:** a new stage 6 shard runs the installed `foundry-backup.sh` through a clean night, a player online and then gone, the GM browser restarted before the run, players online all night, restic failing, Foundry not coming back, and the Docker-cutover stack with a container that restarts during the copy. Each case checks the exit code and that Foundry is running afterwards (`stage6-container-scenarios`).
- **The Pi's campaign world is the truth:** `push-world.ps1` refuses `curse-of-strahd` unless it is a Plan B push-back, a copy newer than a named Pi backup (`-NewerThanSnapshot`), or the Pi has no campaign world yet (`-FirstInstall`). Stage 11 now runs its change check for every `REPLACE_WORLD=1` of a world the Pi already has, and refuses `REPLACE_WORLD=1` for a bundle that names no Pi backup, so newer play on the Pi is never replaced silently.
- **Actor Studio no longer lists Aasimar, Goliath and Orc twice:** the players' species pack held the 2024 Player's Handbook species and the old 2014 "(MotM)" copy of each, and Actor Studio's edition filter missed the pair because the names differ. The seven-book baseline (stage 22 MODE=baseline) now skips those three 2014 copies and removes any copy already in the players' pack; the source entries stay in the hidden module pack and characters that already have one keep it. Changeling and Shifter have no 2024 twin and stay. To undo, empty `SUPERSEDED_SPECIES` in `seven-books-baseline.js` and run the baseline again (Backlog studio-species-dupes-g0).

### Tools

- **Smaller build schemas:** `dnd5e-add-feature` and `dnd5e-create-npc` are about 4,050 characters smaller together (shorter field text, defaults left to the server's validation), and the Build set budget goes down by 4,000 to 25,000 (backlog `build-schema-diet`).
- **Character diary drafts (route B):** `plan-character-diaries` (Play set) plans one private diary
  journal per player character after a marked session. Each journal is visible only to that
  character's player and the GM, text that names a secret term is refused, and one
  `apply-planned-change` writes them all and `undo-change` removes them. It needs the new
  "AI Tool: Character diaries (writes)" switch, off by default (I-183).

### Changed

- **The tool call log says why a call failed:** each failed call line now carries a fixed class (`not-connected`, `timeout`, `switch-off`, `validation` or `other`), never the message text, and the backend logs the message once. `usage:week` and `usage:calls` print errors per class and the three largest results.

### Campaign notes

- **Campaign journals:** a new tool, `plan-campaign-merge` (Prep set), builds GM-only journals in a
  "Campaign" folder (The Brothers, NPCs, Creatures, Locations, Lore, Threads, Sessions, Table), one
  page per thing, Danish and English on every page. New pages, timeline lines, relations and stat
  block links go in as one plan marked _new_; a rewritten summary or clearing the _new_ marks is a
  second plan that always asks. Both show in Recent Changes and undo. The module has a switch
  "AI Tool: Campaign pages (writes)" (on) and "apply additions without confirming" (off); a page
  whose structure was edited away in Foundry is held back instead of overwritten (campaign-journals,
  D-151).
- **Campaign merge plan:** after a notes run, `session_notes campaign` builds the plan that feeds the
  Campaign journals (campaign-merge, D-151): one Claude call on the subscription reads the
  worth-remembering layer, the transcript lines it cites and the Foundry chat log, and the code applies
  the ownership table. Pages for names nobody has confirmed wait and go to the "Names and facts to check"
  page; stats, items, level and ownership stay Foundry's (a difference goes to the check page); house rules
  are written as proposed until Danni confirms; every timeline line links to its transcript line. The plan
  only adds text. The automatic pass builds it once the notes are done.
- **Fix, campaign pages:** a timeline line containing a double quote was added again on every merge
  run, because Foundry stores the quote unescaped; the "already there" check now compares both sides
  the same way.

### Tests

- **Script tests are found by folder:** `scripts/checks.mjs` runs every `*.test.mjs` under `.claude/hooks`, `scripts`, `scripts/pi`, `deploy`, `installer` and `tools` through four folder checks (`hook-tests`, `script-tests`, `pi-tests`, `tool-tests`), so a new test file needs no edit there. Tests that another command runs are a short named list (`TEST_FOLDER_EXCEPTIONS`), and `coverage-check` still proves every test runs.
- **ffmpeg is the default demo recorder:** `demo:take` records with ffmpeg unless `--recorder obs` is given. DEMO-RECORDINGS.md lists the gdigrab switch, the GPU lock and the screen-time OK under "What you need" (backlog `demo-recorder-default`).
- **Demo takes rehearsal:** `npm run demo:rehearse` runs every demo take with `--no-record` in a
  headless browser on a locked test server and prints PASS or FAIL per take with the failing
  step; `npm run kit:run -- --demo-rehearsal` runs it after the kit.
- **The kit says what covers each control it never clicks:** every `write` and `skip` row of the dashboard and player control table now names the spec or scenario that covers it, "by hand", or "none". A unit test fails when the named file does not mention the control, and the dashboard-controls report lists the by-hand and uncovered rows.
- **Kit flake ledger:** `kit:run` keeps a per-scenario history on each PC (`scenario-history.json` in the kit folder) and the runs note gets a "Flaky scenarios" table: a scenario that passed and failed on the same git sha and world is marked flaky, and shows `(flaky)` in the failing list. `node scripts/test-kit/lib/flake-ledger.mjs backfill` seeds it from old reports. The `module-load` repeat failure on the srd world (25 dnd5e blindsight effect errors) is now an expected upstream finding.
- **The kit drives the live strip against real Foundry:** a new full-size scenario, `dashboard-live-strip`, opens `/next/?strip=1` during the boss combat and clicks Next turn, a 1 round condition and its take-off, a monster action, a quick roll with Post results to chat (the kit player joins and rolls), Show next handout and the strip's Undo, reading Foundry after each click. It also opens `/gm`. A new kit GM action `targetToken` targets a token for the monster action.
- **Obsidian mirror live check:** the new full-size kit scenario `obsidian-mirror-live` turns the mirror on for the kit world on server A, waits for one reconcile and checks that notes are written to the test vault (counts above zero, no errors, nothing skipped), that a hand-edited note is left alone and that a deleted actor's note moves to `.trash`. RELEASING gets a five-line plugin smoke list.
- **Kit scenario for the player connector:** `player-connector` restarts the test dashboard with `/mcp/player` on in its local development mode, then calls all eight player tools as the kit's Player: own character, a level-up answer, one book hit, and nothing back for another player's actor or a GM-only journal. The dashboard goes back to normal mode afterwards.
- **The dashboard-controls sweep no longer loses its Undo window to old vault logs:** after a few full kit builds the kit world's vault held tens of megabytes of old session and change logs, so `get-prep-digest` and the change list outlasted the dashboard's 15 second limit, the bridge link dropped and the Undo window did not open after the Everyone tab step. The sweep now moves dated logs over 2 MB from days before today to `vault-archive/<world>/` next to the vault (kept, not deleted) before it starts.
- **docs:ui reads quoted messages:** a quoted message after "says", "shows" or "reads" (or the Danish "viser", "står", "siger") now has to exist in the dashboard source or be listed with a reason in `scripts/docs-ui-exceptions.json`.
- **Home page loops:** the wiki staging stops when a loop value under `images/showcase` lacks the site base prefix, instead of skipping it; the `during-play` demo take ends the combat it started.
- **Menu name test:** `claude-menu-name.test.ts` lists files with `git ls-files -z`, fails instead of skipping when git or a file read fails, and also scans `.html` and `.mjs` files.
- **Tests lows sweep:** the recorder rehearsal exits 1 when the vault push fails and reads the
  discord-bot version; the demo rehearsal wakes from its lock queue on a stop signal, handles
  SIGHUP and falls back when taskkill fails; the live write sweep skips the foundry-setup step
  without dnd5e and checks `--server` with `Object.hasOwn`; the Obsidian mirror scenario scopes its
  skipped check to its own notes (lows-sweep-tests-2026-11-24).
- **Lows sweep, Tests:** the kit flaky list drops marks older than 30 days, keeps every PC's rows, merges `backfill` into the history, locks the history file against two runs at once and ignores untracked files when judging a dirty tree. The runs note and the report name the Foundry build and dnd5e version of the server. The player-connector scenario now checks the final "no longer answers" step with a real request and fails when a tool ignores `name`. `playwright-core` follows `@playwright/test` at `~1.64.0`, and `deps:check` keeps that pair on one range. The outcome-polling tests use a 5 s deadline, and the vault-archive collision test checks the prefixed copy.
- **Monster action buttons have an end-to-end test:** on the fake backend, a hit asks one confirm for all damage parts, an unknown hit verdict never skips the confirm, a miss plans nothing and no target rolls nothing (backlog `monster-actions-e2e`).
- **Outcome polling test no longer flaky under load:** the apply-outcome recovery tests shared an 80 ms wall-clock deadline, so a stalled event loop in the merge gate made one of them give up ("no answer within 0 s"). Recovery tests now use a long deadline; only the give-up test uses the short one. No production change.
- **Lane kit plugin refreshed** for the v0.32.0 release (RELEASING step 0): skills, review agents and the
  plugin version hash match the repo again.
- **Test baselines moved to v0.31 on dnd5e 6.0.6:** the line ratchet baseline is lowered to the files as they stand, and the test kit's new-world template and its fake Foundry now report Foundry 14.370 and dnd5e 6.0.6 instead of 14.368 and 6.0.5. The full modules-all kit passes 30 of 30 on that build.
- **Recorder rehearsal on the pre-gate list:** `npm run kit:recorder -- <folder of tracks>` runs a 60 second `discord-bot rehearse` with one drop of the voice connection on the built bot and writes its PASS or CHECK row to `Test kit runs.md` (backlog `recorder-pre-gate-rehearsal`).
- **One test says who may call each dashboard route:** `route-role-ratchet.test.ts` lists every route the built dashboard registers and asks it with the player token and with no token. A route that answers anything but 401 or 403 must be on a short named public or player list, so a new endpoint is GM only unless someone writes it onto a list on purpose (backlog `route-role-ratchet`).
- **Type checks for the merge runner scripts:** `merge-runner.mjs`, its `merge-runner/` folder, `backlog*.mjs` and `main-red-revert.mjs` now carry `@ts-check` and are part of `npm run typecheck`. No behaviour change (backlog `runner-checkjs`).
- **Dashboard e2e: no more clicks on a sliding window:** the confirm window slides in for 0.16 s, and on a loaded CI runner Playwright could click Cancel where the button had been, which left the window open ("Cancel in the confirm window applies nothing" failed once on main). The dashboard e2e config now runs with reduced motion, as the visual config already does. No product change.
- **Strahd kit layer in the pre-gate list:** the kit docs now name the four PC-only Strahd scenarios and the steps to remake `strahd-kit` from a fresh campaign copy with the live module set.
- **Live sweep unlocks audio in its GM browser:** the browser the merge train and the sweep join
  as Claude now gets one real click after joining, so Foundry unlocks audio and the scene mood
  music step no longer fails on a locked browser. If audio stays locked, the music half is skipped
  with the reason after the darkness half passed. The product's own audio-lock refusal is
  unchanged (sweep-audio-unlock).
- **Test files are type-checked:** every workspace has a `tsconfig.test.json`, and a new `typecheck-tests` check in the `static` group counts the errors per workspace and per error code against `scripts/typecheck-tests-baseline.json`. The count can only go down, and the real mismatches (wrong property, missing name, wrong argument) are held at zero; the mismatches that were there are fixed in the tests.
- **The live write sweep covers six more plan tools:** `plan-npc-turn`, `plan-scene-mood`, `plan-paper-sync`, `plan-room-setup`, `plan-macro` and `plan-foundry-setup` now run plan, apply, read back, undo and read back on a test server, with their switches turned on and put back. `plan-scene-restore` stays a recorded skip (it needs a backup copy of the world on disk), and the coverage test still fails for a `plan-*` tool that is in neither the sweep nor the skip list. The sweep takes `--server A|B|C` to run on a free test server (`write-sweep-new-plans`).

### Docs

- **One name for the Claude Desktop connector menu:** the server instructions, both coach and prep-ritual stubs, the installer text, README, SMOKE-TEST and the guides (English and Danish) all say "the + menu, then Plugins", as the current Claude Desktop shows it. The server instructions take the name from one constant, and a test fails when any tracked doc or stub uses the old "Search and tools" or "+, Connectors" spelling.
- **Claude Free or Pro page rechecked (2026-11-21):** the plan page now matches Anthropic's pages (a weekly limit as well as the five-hour one, Pro price, skills setting name), says the player helper uses Free's one custom connector, and "Not clear yet" is narrowed to what Anthropic still does not state. The connect guide no longer says "daily limit". Danish twins stamped.
- **The GM coach still answers when the server is down:** the coach skill zip and plugin now carry the game night runbook and the troubleshooting page. When `get-skill-guide` fails, the coach reads those and says "from the offline pages". The runbook's two coach tips say what the coach can and cannot do without the server (coach-offline-runbook).
- **Pictures in the dashboard guides:** the dashboard pages and the player page guide now show the
  header, Before, During with the combat strip, Recent Changes with Undo, the Tool Runner, the
  player page and My character, taken from the test fixtures so every name is made up.
  `npm run docs:dashboard-pictures` retakes them all in one command (dashboard-guide-pictures).
- **GM guide for the remote connector:** a new page, "Connect Claude by web address" (English and Danish), explains how to add the five Foundry connectors to Claude with an address and an email sign-in, with no installer and no tunnel key. The installer guide, coach setup, prep ritual, Claude plans and game night runbook now point to it and say what changes (a free plan allows one custom connector, a slow change can show a 524 although it landed).
- **Guides for the late v0.31 features:** English and Danish sections for Spotlight balance, Omens by post approvals, the downtime inbox, My diary and the handout press, each with where it is, what switches it on and what players see. The player guide gets a downtime and diary section and an omens note (I-177, I-180, I-181, I-183, I-184).
- **v0.31 guides clicked through:** the roll tracker, party stash, quests, monster attacks on the strip, Tool Runner pins, Read-aloud, change cards and room whisper were checked against a running test server. The one difference found is fixed in English and Danish: the **On my turn** card sits right under the HP and AC block, and its switch is at the bottom of the page.
- **Docs lows sweep:** the dev setup page now starts from `npm ci` and `npm run green -- --quick`; the Discord bot README and env example list every setting the bot reads; the dnd-helper README describes the stub and `--full` builds and the eight player tools; the architecture page's dashboard player split is up to date; the Remote access guide has one table of every public name with its Access application, a short "Edge rules" section for the two Transform Rules and the settings reference, and the old scaffold moved to `docs/history/REMOTE-ACCESS-SCAFFOLD.md`; the Obsidian guide says which notes need the mirror switch (EN and DA); the join page says who adds an email to the access list; the video checklist is in the demo recording guide; the unused GIF and two unused guide pictures are gone.
- **Docs lows sweep:** the game-night runbook says the GM coach's full pages need the server and the built-in pages do not (EN and DA); the Omens Discord-id bullet is wrapped (EN and DA); the Reveal next step names which entry it takes (EN and DA); the coach stub warns that relative links in the offline pages do not work; the player page and the D&D helper stub say Settings, Plugins; the kit docs and changelog describe the plain Kit line.
- **After a session: notes:** a guide for the GM (English and Danish) from the Discord recording to the players reading the recap: where each page lands in Foundry (GM-only journal "Session notes": Recap, GM summary, Scenes), what stays on the PC, what to review and approve, and how the Recap is revealed from the Handouts queue (notes-publish-guide).
- **Plan B rehearsal on v0.31.0:** restore, start, check and stop ran clean on the rehearsal ports with Foundry 14.370 and dnd5e 6.0.6; the record in PLAN-B.md has the date and versions (PR #1325).
- **Wiki home page shows six short loops:** a roll, an undo, a handout reveal, a scene mood switch, the Cards layout and the turn-order strip, each under one plain sentence in English and Danish (I-192). Each loop shows its poster first and loads when it scrolls into view. `npm run demo:loops` cuts the clips and posters from recorded takes, and the wiki build stops when a loop file is missing or over its size budget.
- **Session 1 readiness checklist:** one page for the live world before the first live session (reading, opening scene, party tokens, handouts, pause, mood presets, night switches, Pi), with how to read each line from a fresh campaign copy without changing the live world.
- **Actor Studio snag lists rechecked on the pinned fork build:** the ten level-1 and the level-3 snag lists in the D&D helper's character-creation page and the player's "Make your character" guide were clicked through again as a player on `2.10.5-aitool.13` (dnd5e 6.1.1, a Cleric to level 3). The Magic Initiate picker, Take Average and the cantrip overlap are fixed; the level-3 window now takes more than two Completes; body armour and a shield are equipped after Confirm. Each line says kept, fixed or changed (backlog item studio-snags-recheck).
- **Dashboard messages quoted in full:** the Omens and My diary guides quote the whole message the
  dashboard shows, so the stricter docs UI check passes on main again (PR #1248).

### Remote access

- **The Cloudflare drift check covers the whole live setup:** besides applications, policies, DNS and route
  hostname and service, it now compares route path, the tunnel's origin Access check, every tunnel by name,
  the Transform Rules, Worker routes and each service token's expiry, and prints a `WARN` line for a token
  under 60 days from expiry. A test fails when the read code gets a field the compare does not check.
  `docs/dev/REMOTE-ACCESS.md` says to run it before each gate and at the weekly check (backlog item
  cloudflare-drift-coverage).

### MCP server

- **Connector instructions once:** the long instruction text (plan story, journal rules, every set) is now sent only by the Core connector. Play, Prep, Build and Admin each send a short text under 700 characters: their own set line, the "say which set to switch on first" rule and the reply-language line. Saves about 1,600 characters of context per extra connector; the sizes are measured in the tool catalogue test.

### Dashboard

- **Spotlight matches characters by actor id:** the tally now sends each character's actor id, and
  the card pairs it with the party roster by id, so a log name that shares a first word with
  another character no longer folds into the wrong row (dashboard-wire-lows).
- **Changes link waits for the note:** `list-recent-changes` adds `notePartWritten`, and the
  Obsidian export records which Changes notes it wrote. The note link opens the month note until a
  new `-pN` part exists, instead of a note that is not there yet.
- **Player pages poll lighter:** `/api/me` and the party stash share one sheet read per player,
  remembered for 4 seconds and cleared on a game event, a roll or a portrait change. The stash reads
  all players at once instead of one after another (item me-poll-load).
- **My character counts its own use:** the `/me` page now reports which of its cards and buttons each player uses (view buttons, character switch, diary, downtime, helper download, print), as counts under `me.*` names with no typed text. They show per player in who-uses-what (item `me-usage-tracking`).
- **My character says the table is closed:** when the world is not open, a player with a valid link now sees "The table is not open right now" instead of "This link is not valid"; the page keeps what it already showed. A wrong link still says so.
- **Spotlight balance is per play session:** the tally starts at the open session's start, so a new
  session begins at zero and a dashboard restart mid-session shows the same numbers again. The card
  says "this session" while a session is open (item `spotlight-per-session`).
- **The dashboard loads about 8 KB lighter:** the toast stack and the hover tips (tooltips) are fetched after the first paint instead of with it, and the client-versions texts come from the browser-safe shared entry. The first load is 141.6 KB of the 150 KB limit. A tip shows from about a second after the page opens, or on the first hover (a tip no longer opens at once right after its neighbour's; a focused control waits for its blur before getting its tip). If the toast chunk cannot load, a plain list shows the texts (backlog `first-load-diet`, `web-shared-browser-import`).
- **A lint rule keeps the dashboard page off the main shared entry:** a value import from `@gnuminator/shared` under `web/src` now fails lint; use `@gnuminator/shared/browser`, or `import type`.

### Module

- **Picture change says "100 of N":** the player-portrait upload reply adds `placedTotal`, so the
  plan for a character with more than 100 placed tokens says how many were left out.
- **Seven unused bridge handlers removed:** `requestAbilityCheck`, `requestAttackRoll`,
  `addActorsToScene`, `updateCampaignProgress`, `getEnhancedCreatureIndex` and the camelCase twins
  `getTokenDetails` and `getAvailableConditions` had no caller (the kebab-case names stay). A new
  contract test fails on any registered handler the backend and dashboard never send.

### Process

- **`/ready` names the fix for a drift refusal:** when the drift check would refuse the head, `lane-ready.mjs` lists each failing guard with the exact command to run (`docs:tools`, the line, lint and em-dash baseline updates), and runs the drift check itself when the gate skipped it because something else failed first. No ready line is written until it passes.
- **Narrower rule for lows:** a reviewer files a low only when a user would notice it or it can give a wrong result, and each ledger line names its file so the next lane touching that file fixes it in passing. `status --planner` now lists a lows ledger for a sweep at 20 lines or when it holds a line older than a month (it was over 10 lines); a test keeps the lane and planner skills in step with that number (backlog `lows-rule-after-g0`).

### Claude

- **Table house rules come before the book:** the rules question prompt, the D&D helper rules page and the GM coach now check the world journal Table in the Campaign folder first, answer with a house rule when one applies (marked "house rule" in the source), and treat a line marked not yet agreed as a proposal. The rules themselves live only in the GM's world journal, not in the repo.

### Tooling

- **Lane kit plugin ready to install:** the built `foundry-lane-kit` plugin and its marketplace file are now committed, with install and update steps in `docs/dev/LANE-PLUGIN.md` and a refresh step in RELEASING. Its version is the tool version plus a hash of the kit, so once the copy is rebuilt, a skill or hook change reaches every PC's `plugin update`, also between releases. New scripts `plugin:build`, `plugin:check` and `plugin:install-check` (I-161).
- **Weekly check writes itself:** `npm run usage:now` appends the closed week's section to the vault `Weekly check.md` on its first run after the weekly reset (later runs write nothing), so the planner skill no longer has a Saturday step (backlog item weekly-check-auto).

### Fixed

- **Tests lows sweep:** the tool-eval fixture uses the current Claude menu name, `scripts/site/build.test.mjs` is a named test-folder exception (it runs in wiki.yml), `auto.ps1 -Session` refuses a path or wildcard, and a leftover `if True:` block in a session-notes test is gone.

### Session notes

- **A note can stay with a names-check answer:** `name-answers.json` may hold a `note_en` on an
  answer, and both "Names and facts to check" pages show it as "Note on the answer" (for example
  "not confirmed by the GM"). Used for the session 0 write-back (backlog item `s0-names-writeback`).
- **Names and facts to check:** every notes run writes a page per language in the session's `notes/` folder with the uncertain names (spelling variants merged, count, timestamp links, a suggestion from `names.txt`) and a few facts where a hint disagrees with its owner. The reviewer writes the right spelling, `same as X` or `not a name`; the next run reads the answers into `names.txt` and `rules.json` and rewrites only the scenes they touch. `session-notes check <session>` does the page and the answers without a Claude call (backlog `names-check-page`).
- **Names check cards for any session:** `node scripts/names-check.mjs <session>` builds the cards for a names-check page from the raw transcript. Each card shows up to three raw lines with the hit highlighted, the cleaner's line from the same speaker and a clip of about 6 s either side from that speaker's own track (mp4 audio). A sweep lists names beyond the pipeline's list and cards that may be the same name (backlog `names-check-pipeline`).
- **Character and worth-remembering notes:** `session_notes run --layers` now also writes
  `characters.da/en.md` (one section per player character: what they revealed, choices, ties,
  open hooks) and `remember.da/en.md` (facts, names, places, promises, hooks and table
  agreements), each point cited to transcript lines. GM only: linked from `index.da.md`, added
  to the GM summary page on publish, never in the player recap. One Claude call per layer on the
  subscription.
- **A fixed format for the session notes, in both languages:** every session now gets the same pages in Danish and English (`index`, `scenes`, `table`, `characters`, `remember`, `summary`, `recap.player`, `transcript`, `raw`). A scene has the same headings in the same order, "None" or "Ingen" when empty, and a scene that was all at the table is a short stub. What was said at the table (house rules, play style, planning) goes to a new Table page instead of being written as something a character chose. One timestamp link per line, quotes keep the spoken words with an English translation in brackets, character pages read "X, played by Y" and carry no GM section, and name variants stay out of the notes. The scene writer now rejects a placeholder summary and the session writer turns an English "GM only" in Danish text into "Kun for GM" (backlog `notes-format-template`).
- **Names come from the real world:** `voice-stack.ps1 names` reads the Pi dashboard when the user variable `FVTT_NAMES_DASHBOARD` is set (token from `GM_DASHBOARD_TOKEN`), and refuses a dashboard whose world is not the campaign (`curse-of-strahd`, or `FVTT_CAMPAIGN_WORLD`) unless `-AnyWorld` is given, so a test world's names no longer end up in `names.txt`. A good read is saved to `campaign-names.txt` in the sessions folder and used when the dashboard is down (backlog `notes-names-real-world`).
- **One roster for every recording:** a hand-kept `roster.json` in the sessions folder maps Discord user ids to character (and pronouns) and names the GM. The notes run uses it for every recording, so the prompt shows the GM line and the character names without a `speakers.json` edit; a session's own `speakers.json` still wins. `session-notes roster check <session>` lists speakers the roster does not know (backlog `notes-roster`).
- **Pronouns from the roster:** a `"pronouns"` entry in `speakers.json` (for example `"he/him"`) reaches the writer prompts; anyone without one is written with they/them, so the GM is never guessed as "she".
- **NPC names in English:** each NPC now has `name_da`, `name_en` and `aliases`; English notes show English labels (not "Kommandøren"). Notes from before the change still render.
- **One entry per NPC:** an NPC heard under several spellings in a session (Vesperholt, Vesperhult) is merged within a scene and across scenes, with the other spellings listed as "also heard as".
- **Notes status and the approved recap travel over the bridge:** the notes run now sends how it
  ended (`done`, `paused`, `failed` and so on) and the approved player recap to the bridge
  (`session-notes report`, last step of `auto.ps1`), and the dashboard's After card and "Previously
  on" read them from the bridge. A dashboard on the Pi, with no sessions folder, now shows
  "paused" or "failed". The folder on the PC is still the fallback for an old bridge.
- **Only dated `*-discord` folders count as sessions:** `livekit-recordings`, `.incoming` and other
  scratch folders no longer stand in for the newest session in the After card, "Previously on" or
  the prep digest.
- **A failed session summary says so:** when the scene notes are written but the summary call fails, the run exits 78 with its own status text ("The session summary could not be written (run 1 of 3)") instead of "Notes written" or a missing in-depth notes message. Failed runs are counted like raw scenes (30 minutes apart); after three the calls stop until the notes change. The GM bot channel is told once per session.
- **One command per recording:** `tools/session-notes/session.ps1 <session>` pulls the recording from the
  Pi, checks consent, builds names, transcribes under the GPU lock, writes the notes and publishes them,
  to the test bridge unless `-Real` is given. The skill and both READMEs now name it as the current way
  until G2.

### Videos

- **Takes record the build they filmed:** `take.json` carries the repo commit, whether the tree had
  uncommitted changes and the dashboard version; `demo:compose` copies them into
  `<cut>.builds.json`, and `scripts/demo/older-builds.mjs <compose-out> --since <commit>` lists the
  chapters filmed before a commit (Backlog `take-records-build`).
- **The narration README names the GM video narrator:** the deeper reference clips at speed 0.76,
  with Mic only the fallback. A `voices.local` file outside the repo names the clips, so scripts
  say `voice: deep` (Backlog `narration-settled-voices`).

### Pre-flight

- **Players can build and level:** pre-flight has a new row that reads the Player role's "Create New Actors" permission and Actor Studio's Level Up and Milestone Levelling settings, and says in one line whether players can build and level their characters. It warns when they cannot, and is left out when Actor Studio is not active.
- **Tested versions check:** the pre-flight shows one "to fix" line when the world's Foundry build or
  dnd5e version differs from the pair the release was tested on (Foundry 14.370 with dnd5e 6.0.6 now).
  The pair is one constant that `scripts/sync-version.mjs --tested` bumps at release time. Any
  difference counts, so a Foundry patch update or the move to dnd5e 6.1.1 shows the line until the
  constant is bumped.

### Discord bot

- **Record-start nudge:** a play session open for 5 minutes with no recording gives one line in #gm-bot, and a recording still running 30 minutes after the session ended gives one line. Both also show as a dot on the dashboard health line while they last (item record-start-nudge).
- **A stuck voice reconnect is cut after 30 seconds:** if the recorder's connection is not Ready 30 seconds after it began reconnecting (hung in Signalling or Connecting), it is destroyed so the normal rejoin path and its alerts run (backlog `recorder-reconnect-watchdog`).
- **A DM when a recording was never pulled:** the bot's 15 minute owner check sends one DM for a converted session with no `.pulled` marker after 24 hours, and a reminder every 24 hours until it is pulled (backlog `recorder-unpulled-notice`).

## v0.31.0 (released 2026-11-20): timed conditions, GM tool sets as web connectors, a downtime inbox and the last build before session 0

**Wire contracts:** additive only. New tools `plan-macro` (build set), `get-read-aloud` and `plan-handout-press` (play set) and `draft-omens` (prep set), a new bridge handler for the handout press image upload (`uploadHandoutImage`), new control-link messages `record_call` (the tool call log) and `remote_gm_list` and `remote_gm_call` (the dashboard's GM connectors), a new `ends` field on the condition change in `plan-actor-change`, and the dashboard's `/mcp/<set>` connector paths. The old tool name `get-compendium-entry-full` is gone: the router no longer answers it, so a saved prompt that still uses it must say `get-compendium-item` (with `itemId` for the old `entryId`).

### Process and tooling

- **`backlog.mjs set`:** a lane can now change one planning field of a Backlog item (title, the link of a claimed item, board, gate, area, blocked by, depends on, touches, source, done when) through the tool, so board fixes no longer need a hand edit of `Backlog.md`.
- **Lane kit plugin install check:** `node scripts/lane-plugin-install-check.mjs` builds the `foundry-lane-kit` plugin into a temporary marketplace, installs it into a clean Claude Code profile, checks the skills, agents, `/ready` and hook scripts that landed, runs two installed guard hooks, and proves a version bump reaches the profile. It uses a throwaway profile, so nothing on the PC changes (I-161).
- **Lane kit as a Claude Code plugin (first slice):** `node scripts/build-lane-plugin.mjs` builds the plugin `foundry-lane-kit` (every skill, the review agents, the `/ready` command and the guard hooks, with plugin-root hook paths) from `.claude/`, plus a marketplace file; `--check` reports drift. `.claude/` stays the one place to edit, so running lanes are not affected. The built copy is committed at release, not per pull request (I-161).
- **`/ready` for lanes:** `node scripts/lane-ready.mjs` runs the merge gate's own dry run, checks that the PR names its Backlog item, and then either writes the ready line or prints one list of everything that is missing, so paperwork and drift refusals stop at the lane instead of at the merge runner (I-156).
- **Process lows swept:** the release red-post notice now repeats when the kind of red changes (failed, then could not run) and is marked after it is posted; the merge-runner notice store keeps 1000 keys instead of 200; the plugin install check compares install paths with a separator, quotes the sed path and times out a hook after 30 seconds; the refresh module comment names the tool-reference test and the lease push; new tests cover the refresh refusal for a head already in main and the two-parent refresh merge.

### Player helper

- **Backstory and roleplay buddy skill:** a second player skill (`foundry-backstory-buddy`) that
  installs next to the D&D helper, reads only the player's own sheet and the handouts the GM has
  revealed, and ends with one copy-ready note. Build with `npm run backstory-buddy`; a test checks
  that the skill text names only player tools and none of the player deny-list terms (I-182).
- **Character diaries:** a player can ask their Claude helper for a short in-character diary entry
  about the last session (it asks for one feeling first and names only facts the player has been
  shown), edit it, and save it under **My diary** on their My character page. Entries are kept
  per player on the table's server, and no other page or player sees them (I-183).
- **Diary fixes:** My diary retries its first load when you open it again after a failure, says so when
  the table keeps diaries in memory only, shows visible labels on its two fields, and ignores saved
  entries that lack a timestamp.

### Claude Desktop

- **Change cards inside Claude:** in hosts that support MCP Apps, a `plan-*` tool (core, play, build and admin sets; prep plans stay text only for now) shows a small
  read-only card with the diff (before and after) next to the text plan. The text plan is still
  returned, and Apply still goes through `apply-planned-change` with Claude's own approval. Hosts
  without the extension show text only (I-187).

### Tests

- **Cheap CI failures caught before the push:** `npm run green -- --quick` now runs the unused-code ratchet (about 8 s) when TypeScript sources or manifests changed, and the live-sweep coverage test (about 1 s, "add a sweep step (or a recorded skip) for: ...") when a tool module, the tool sets page or the sweep changed. `unused:ratchet` lists the unused exports, types and files in the files the branch changed (ci-cheap-failures).
- **Em-dash sweep, scripts:** comments in `scripts/` smoke tests and the live read sweep, and in `.gitignore`, now use colons and full stops instead of em dashes. No behaviour changed (`em-dash-sweep`).
- **Em-dash sweep, shared:** comments in `shared/` now use commas, colons and full stops instead of em dashes. No code or wire value changed (`em-dash-sweep`).
- **Scene fixture:** `kit fixture` adds a scene, two named tokens and a party group to the kit world
  (idempotent, kit-flagged, local target only), so the canvas probes find something to work on in a
  world without a campaign scene (I-028 pass 2).
- **Full modules-all kit goes green:** the AC5e roll-mode scenario rolls the hero's Unarmed Strike (the hero has no "Kit Sword", so the attack never went through dnd5e), and the known-finding cap for the Automated Animations null-id error is 100, since the full kit rolls far more than a smoke run (Backlog `kit-green-pre-release`).
- **CI and test lows, sweep 2:** a pull request now also bundles the bridge with esbuild (`bundle-server` check), so an esbuild bump fails there and not at the next release. The kit's scene fixture tops up a fixture scene left without tokens by an interrupted run, `chooseStandardArrayMethod` has stub tests with a fake Playwright locator and the drift-check test for the worktree's own shared build now fails without that build.
- **CI and tests lows sweep:** the Standard Array picker in the player-run kit script clicks the option by its text and checks it stuck, the AC5E roll-mode scenario asserts the hero has Unarmed Strike, actor-image has a test for an unset data folder, the redundant `logger.child` lines are gone from seven tests, and the Pi group paths docblock names the whole workflows folder.
- **Four red kit scenarios fixed in the kit:** foundry-controls closed the revealed Tarokka page while dnd5e was still syncing its sidebar (a race that raised a new console error group); the bridge probe and monsters-every now retry for 45 s when the bridge link drops for a few seconds mid-run, which failed heroes-features-deep, heroes-features-use and monsters-every on 2026-11-18 (nightly-kit-4-red).
- **Nightly kit green again:** the bridge-health check no longer expects the player tools in `/api/tools` (only `/mcp/player` serves them); real-character-flows switches dnd5e's "auto apply downed" on for its 0 HP steps and restores it; two known console errors (Automated Animations `getTokenFromItemID`, the already-deleted effect socket error) are on the expected list.

### Process

- **`npm run ci:health`:** prints how CI ran in the last 24 hours and 7 days (runs, failed, cancelled, red main runs, median and p90 minutes). The Saturday `usage:week -- --write-vault` run adds the 7 day figures as `ci-*` lines to the vault note Weekly check, where the Board reads them (I-160).
- **CI skips the Pi scripts group on a pull request that touches no Pi input:** `build-test` shows a "pi: skipped" summary line and stays green, so the required checks never hang. Pushes to main, merge_group and dispatch runs always run it. The three Pi checks that read package sources and docs (world switches, runtime imports, Obsidian guides) moved to the scripts group, so they never skip (I-159).
- **The merge runner regenerates the tool pages itself:** a PR that fell behind main because both
  added a tool no longer needs a lane turn. The runner takes the lane's side of a conflict in the
  generated tool pages, runs `npm run docs:tools`, commits it in the refresh merge and the gate
  runs again. Any other conflict, a failing regeneration or a baseline that would go up is refused
  as before. The gate's review carry ignores the generated tool pages (I-158).
- **Merge runner starts the release:** when every PR and item a `release-*` Backlog item depends on has merged, the runner runs `live:roundtrip` on main (own test server lock, the merge train is untouched), posts once in #pr-log and adds a due-today Waiting item that the release is ready to tag (`backlog.mjs waiting`). `--release-session` (off by default) also starts a headless Sonnet release session that stops before the tag and the Pi. It never tags, releases or changes the Pi.
- **Ready-line hint:** "Ready but no ready line" no longer names a `progress` command for a PR whose Backlog item does not exist; it says no item exists and gives an `add` command, then the `progress` command.

### Fixes

- **Merge refusals say why:** a failing CI check in a refusal now names the failing step (and the
  job's first annotation), a job that hit its limit reads "timed out after 25 min", and a green
  PR makes no extra gh call. drift-check runs a guard once more when Vitest could not start a
  worker, and a refusal that still fails that way is marked as infrastructure, not the PR, so the
  merge runner tries it again by itself (I-157).
- **No flashing console windows on Windows:** the merge runner, the merge gate, `drift-check`, the
  heavy lock and `npm run green` start every child process with `windowsHide: true`, so a merge
  round or a quick check no longer pops up command windows (item `hide-console-flashes`).
- **Merge runner gates a rewritten ready line:** a PR refused by the gate stays refused only while
  its ready line is gone; when the lane writes a ready line again for the same head, the runner
  gates it in the next round instead of skipping it until a restart.
- **Dashboard lows sweep 6:** "Previously on" names which language's voice failed and stops
  listing it once that voice exists, removes render folders of an old recap text when a new voice
  starts, and on Windows ends the whole narration process tree when it times out. The downtime
  inbox finds its world from the player's link after a dashboard restart with no table open.
- **Docs lows sweep:** the player helper page says a connected player sees nine tools (the seven table tools plus the two guide tools) in English and Danish, the dashboard README describes the full player view, the release guide lists every file `version:sync` stamps, the voice stack README says the sessions folder must exist, comments and notes point at the pages the Pi and test kit text moved to, and the wiki staging now stops with an error when a Danish GM page links into `docs/da/foundry` instead of quietly making a GitHub link.
- **Tool call log:** a player's `get-my-handouts` and `get-my-play-stats` calls (answered by the dashboard) now reach the call log through a new `record_call` bridge message; day files older than 90 days are deleted. `npm run usage:calls` prints the "bridge writes the log" note only when the PC log is empty (the stale-connector hint still shows whenever it applies).
- **Renown:** `get-renown` no longer returns the creature list (only the planner needs it), "who can join a faction" follows dnd5e's `system.isCreature`, and an unknown faction says that a faction in a compendium has to be imported into the world first.
- **Tools:** the `get-compendium-entry-full` alias now has an end release (0.31) that a test enforces; a relative `FVTT_DATA_DIR` gives an absolute portrait folder.
- **Undo and the Prone it removes:** the "Also removed: Prone" line is written after the undo ran and only for a Prone that was really removed. A second change that leaves a hero at 0 HP no longer claims the first change's Prone.
- **Renamed tools:** a call to an old tool name now logs under the tool set of the tool it became, and a cut result names that tool's parameters.
- **Who uses what:** the Claude connector and client rows carry a short per-PC id, so two PCs on one bridge are two rows.
- **plan-macro:** the description says how to write a random index the macro check accepts.
- **Small MCP tools fixes:** a backend that never took the lock no longer deletes another backend's lock file on exit; an omen finished as sent after a reopen and edit keeps the text that was actually sent; handout presses wrap very long words and mark sideways overflow.
- **Module lows sweep:** an error with no message now reports its name instead of an empty string,
  the lint message for the module's shared imports names `@gnuminator/shared/browser`, and the
  write-gate docs say which write functions call `requireWriteOperations`. Test titles, comments
  and one unused export were tidied, and the room whisper test now covers the 120 character name
  refusal.
- **Process lows swept:** the merge runner has tests for a failed ready-line write after a refresh and for the train tick running before the ready line is re-read, the `set` CLI tests cover the link format check and retitling on the CRLF vault, `Get-DataFolder` has a test, and the recap inbox pulls with `--autostash` and documents that its clone needs an upstream.
- **Picture links:** `plan-actor-image` now refuses a link whose target is not a drive path or a relative path on Windows, and skips its link walk only for a file that is itself in a network folder; tests cover a local junction chain, and the PC-creation test fixtures use neutral names.
- **Test lows swept:** the build-watch test no longer outruns its timeout or skips cleanup, the lock test tolerates the ARM thread name, the nightly kit docs name the 12:00 retry, and `ranToday`, the planner kit line and the game-day brief allowlist have tests.
- **Pi backup no longer counts the Assistant GM as a player:** after a quick restart of the GM browser, systemd could report an invocation id its journal lines did not carry, so the nightly backup saw "1 player online", waited three hours and skipped the night. The join check now also matches the run's main PID (Pi stage 6 and the shared helper in lib.sh).
- **Actor Studio no longer opens on an empty Abilities tab:** with both Standard Array and Point Buy on, the tab starts on Standard Array (fork change on branch `l-s0/ability-default`, shipped with the next fork release). The player test run (`scripts/test-kit/player-run.mjs`) now picks Standard Array from the method list when the tab does not start on it.
- **Server tests share one tool harness:** the last seven own `makeTools` copies and the last two own logger stubs in `packages/mcp-server` tests now use `make-tool-harness.ts` or `makeLogger`; both harness ratchet counts fall to 0.
- **Server tests share one logger stub:** the tool tests under `packages/mcp-server/src/tools` now use `makeLogger` instead of their own copies; the harness ratchet falls from 20 to 2 own logger stubs.
- **Undoing an AI damage that dropped a hero to 0 HP also stands them up:** dnd5e adds a Prone
  effect together with Unconscious, and the undo only reversed the hit points, so the hero stayed
  prone. The change journal now files that Prone effect under the AI change, and Undo (the Undo
  button, `undo-change` and a planned undo) removes it with the hit points.

### Installer

- **The client updates itself without the tunnel too:** a direct (Tailscale) install now ships `client-update.ps1`, switches automatic updates on the first time, and registers its own sign-in task. It reads the table's version from the address you gave the installer (read-only), and keeps the SHA256SUMS check, the "only when Claude Desktop is closed" rule and the rollback. An upgrade keeps an earlier off choice; a silent install with `/NOAUTOUPDATE` leaves it off. A new Start menu entry, **Update the client now**, updates on demand (tunnel and direct installs). Item client-autoupdate-direct.
- **Claude Code no longer blocks the client auto-update:** the updater only counts Claude Desktop as running, not Claude Code's `claude.exe` (under `.local\bin`, `.claude` or `node_modules`). A failed launch of the updater at sign-in is now written to `update.log`, and the updater header says the checksum is an integrity check only.

### Docs

- **Setup pages use the path Claude Desktop shows now:** the GM coach, D&D helper and player helper setup pages (English and Danish) say Settings, Plugins (filters All, Connectors, Skills; the Add menu for the marketplace; the three cards under Discover) instead of Customize, and tell readers to remove an earlier zip skill (By you) once the plugin is installed. The in-chat update notice (`skillStubNotice`) now points to the same Settings, Plugins, Skills path.
- **Game-day brief:** a read-only scheduled Claude task that runs the pre-flight check and the prep digest and sends one push line to the tool admin, set to run two hours before a game night; it uses no write tool and no paid API. The task definition and install note ship in `deploy/scheduled-tasks/game-day-brief/`, a test keeps it to the two read tools, and the game night runbook mentions it (I-162).
- **Guides cover the v0.31 features (English and Danish):** the GM and player guides now explain the quest log, party stash and "On my turn" card on the player pages, the roll tracker, monster attacks on the live strip, tablet use, Tool Runner pins, the Read-aloud drawer, the Loose ends report, the Campaign Atlas canvases, Discord `/recap`, `/npc` and `/handouts`, change cards, the macro forge, floor-aware tools, the room whisper and undo of a Prone hit.
- **Actor Studio picture without test names:** the picture in the "make a character" guide now shows only the Create Actor and Actor Studio buttons, cropped so no test actor names appear.
- **Tool-set sizes refreshed:** `docs/reference/TOOL-SETS.md` now shows the measured sizes of every set and the total. The room whisper line in the GM guide (English and Danish) no longer says players see nothing at all.
- **"Let's prep" skill for the GM:** a new skill, `foundry-prep-ritual`, walks the GM through the 30-minute prep in five fixed steps (last session, loose ends, this night's scenes, encounter budget, handouts), one question at a time, and ends with the pre-flight result. It uses only existing prep tools; a test fails if one is renamed. New guide page `docs/gm/prep-ritual.md`; the zip builds with `node tools/prep-ritual/build.mjs`.
- **Session 0 walkthrough script:** a ten minute click-by-click script for the recorded tool walkthrough, in English and Danish.

### Tools

- **`get-compendium-entry-full` is gone:** the one-release alias ended with 0.31 and was deleted, along with its test lines. Use `get-compendium-item` (`itemId` instead of `entryId`).
- **Conditions that end at the end of a turn:** the condition change in `plan-actor-change` takes
  `ends: turn-end` (or `turn-start`) beside `rounds`, so "frightened until the end of its next turn"
  is one plan. The plan line says when it ends, and Undo removes it again (I-169).
- **Look-alike tools, part 4:** tool descriptions no longer name a tool that lives in another set (for example the creature filter, the session log or the token details), so Claude with only some sets on is not pointed at tools it does not have.
- **Macro forge (`plan-macro`):** the AI can plan a script macro for the GM. The plan shows the full source and a plain-English summary, the macro is created GM-only and flagged, and undo deletes it. It sits behind its own off-by-default switch "AI Tool: Macro forge (writes)". The source is parsed and checked against an allowlist when planned and again when applied (only Foundry's own names, no network, browser storage, other pages, dynamic code, other macros, picture or file fields, web addresses or computed member names). It is a guard against mistakes, not a sandbox, and a determined author can still find ways round the list: the full source appears in the plan for the GM to read before confirming. A plan can never edit a macro's script or owners (I-189).
- **`get-read-aloud` (play set):** the boxed read-aloud text of a scene's linked pages, read from
  the world on request (I-167).

### Dashboard

- **Stash card and recorder polish:** the player stash card says so when nothing is carried or the
  load failed, keeps its search box in view in a long stash, uses the muted text colour instead of
  faded text, announces list changes, and a hidden item no longer shows its quantity. A speaker
  under half a second shows 1 s instead of 0 s on the recorder card, and a failed stash read
  answers 503 instead of hanging.
- **Downtime inbox:** on "My character" a player writes what their character does between sessions
  (up to ten short entries, edit and delete their own). Nobody else sees them on /player or /me.
  The prep digest lists everyone's entries for the GM, marked "from player" as wishes, not as
  things that happened (I-180).
- **Monster actions, small fixes:** the pressed action button says it is busy while its roll runs, and picking another creature no longer wipes the result line. The confirm window for damage after an unknown hit now says "Hit not confirmed (check the chat card)".
- **Nudge button label:** after "Nudge sent" the roll bar's nudge button now says so to screen readers too, and e2e cases cover the Nudge and Post results buttons.
- **Monster action buttons on the live strip:** pick one creature that is not a player character and up to four of its weapon attacks show as buttons under the pick bar. A click rolls the attack against the creature you targeted in Foundry (the roll and its damage appear in Foundry's chat as normal), shows one result line, and puts the damage on the target only after a confirm, unless the live-play "apply without confirming" switch is on. With no target, or more than one, it says so and rolls nothing (I-165).
- **Party stash on the player page:** a card with what the party carries, by character, a search by item name and the group's total gold. Items that are not identified (or flagged secret) show only as "Unidentified item"; only the players' own characters are read (I-175).
- **Previously on:** a card in the After view posts last night's approved player recap to chat in
  Danish or English and plays it spoken on the GM's PC (local narration voice, no paid service).
  Off unless `FOUNDRY_AI_PREVIOUSLY_ON=1` is set; needs GM Actions on (item previously-on).
- **Quest log on the player page:** open quests show the day the GM revealed them, finished quests are struck through under "Done" (failed ones carry a "Failed" tag), and the recap card starts with a one-line "Last time". Players still see only what the GM revealed (I-171).
- **Read-aloud shelf:** a new "📖 Read-aloud" drawer under Advanced shows the boxed read-aloud
  text of the journal pages the scene links (the scene's own link and its map pins), in order. Show
  opens a block full size, Copy puts it on the clipboard. The text is read from the world when the
  drawer opens and is never stored; a scene with no boxed text says so (I-167).
- **Roll tracker:** the roll bar's status line now has an id per ask, turns green when everyone has
  rolled and offers **Post results to chat** ("Perception Skill Check: Brenna 17, Tom 9."). A player
  who has not answered after 5 minutes gets a **Nudge** button that posts "Still waiting for Tom:
  Perception Skill Check." to chat. Works for the whole party and for a single character (I-166).
- **Player page polish after the session 0 rehearsal:** the Party stash card now matches the other cards (same heading band, a search box that follows the theme instead of a white bar, a line for characters that carry nothing), and the page content is centered on wide screens instead of hugging the left edge.
- **Spotlight balance:** a GM-only card under the Live Feed on the During screen shows a bar per player character for what they did (rolls, damage rolls and item uses from the play log), and, while the Discord recorder runs, a second bar for speaking time. A hint names a character with little spotlight, but only once the party has taken as many actions as the GM sets (default 20, 0 turns hints off). The card can be hidden. Nothing of it reaches `/player` (I-177).
- **Tablet remote for the Live view:** on a touch screen or a screen up to a 10 inch tablet in
  landscape, every button, select and checkbox label on the Live view is at least 44 px and the page
  never scrolls sideways. Holding a finger on a control for half a second shows its tooltip text
  as a toast, so nothing depends on hover (I-191).
- **Pinned tools and recent runs in the Tool Runner:** any tool form can be saved as a named pin (📌 Pin) and shows as a button in a "Pinned" row on the During bar. A read runs at once and shows its answer under the row; a plan or a write still goes through GM Actions and the confirm window. Pins can be renamed and removed in the Tool Runner, which also lists the last eight runs (click one to refill the form) and the three calls used most, each with a Pin button. Pins are kept in the GM's browser (tool-runner-pins; I-174).
- **"On my turn" card:** My character lists what a character can do, grouped by action, bonus action, reaction and free, and a switch under the sheet hides it (I-170).
- **The Veil on the player pages:** when the GM's theme is The Veil, `/me` now gets the same
  self-hosted Gloock and Spectral type, the mist and the lamplit selection as `/player`; the
  `/player` header wraps cleanly on a phone and its buttons and selects use the Veil font. No
  external fonts. Veil screens of both pages join the screenshot and axe checks (I-179).

### Discord bot

- **Lookups for players:** `/recap`, `/npc <name>` and `/handouts` answer from the handouts the GM has revealed to everyone, the same data the player page shows. The answer is the handout's own text, only the asker sees it, and an unrevealed name says "Nothing revealed yet". No AI call (I-186).

### Module

- **Floor-aware tools:** on a scene with more than one Scene Level, `get-token-positions` lists the level of each token and `measure-distance` counts height and says which level each token is on, with the map and height parts apart. A flat scene answers as before (I-178).
- **Room setup hazard warns about unused options:** a hazard plan now lists options that do not
  apply to its kind (for example an effect uuid on difficult terrain) in the plan warnings instead
  of ignoring them silently (lows sweep; PR #1141).
- **Six module updates pinned for the Pi before G0:** 3ds-atlas 1.6.2, autoanimations 8.0.7, calendaria 1.4.10, combat-tracker-dock 5.0.5, dice-calculator 4.0.7 and travel-pace 5.4.1 passed the module rehearsal on test server A and are in the PC module archive for Pi stage 25. The foundry-modules skill index names the new versions.
- **Room-enter whisper:** `plan-room-setup` has a new `whisper` action. It makes a GM-only Region that whispers a room card to the GMs when a token enters it. The card text sits on a GM-only journal entry made in the same plan, and players are shown nothing. It goes through plan, confirm and undo like the other room setup actions (I-168).
- **Stingers on the table TV:** a natural 20 or 1 on an attack or saving throw flashes a 2 second overlay on the Table TV user's screen only. A world setting, "Table TV stingers", turns it off or limits it to natural 20s; never more than one every 20 seconds (I-176).

### Prep

- **Handout press:** the new tool `plan-handout-press` (Play set; the Prep set is full) turns supplied text into a handout picture, a letter on aged paper with a wax seal, a notice or a card, rendered with the Edge, Chrome or Chromium already installed on the computer the backend runs on (the Pi has none) (no image AI, no downloads, about two seconds). Applying the plan adds a hidden image page to the "Handouts" journal; queue and reveal it the usual way, and Undo removes the page (undoing the plan that created the Handouts journal removes the journal with every pressed page added since). Text that names a secret term is refused. Needs the "Handouts" switch (I-184). Wire contracts: additive only, the new bridge handler `uploadHandoutImage` (in the write gate).
- **Loose ends report:** `get-prep-digest` gets a `looseEnds` part and the Prep drawer a "Loose ends" section. It names the open quests nobody updated for two sessions, the NPCs who acted in one session only and the scenes not used for two sessions, each with "last seen session N", plus a count of scenes never used. Read-only, from the play log and session log, no new tool (I-172).
- **Omens by post:** between sessions Claude drafts one short private text per player (`draft-omens`,
  Prep set). The GM approves each one in the Prep drawer's new "Omens by post" list; the Discord bot
  (`DISCORD_OMENS=1`, off by default) then sends only approved texts, each to that player's own
  Discord account, once. A text that names a Tarokka card name is flagged and needs a confirmation. Claude can draft
  but cannot approve or send (I-181).

### Orange Pi

- **Veil look on Foundry's join page, built, not deployed:** a small Cloudflare Worker
  (`deploy/cloudflare/join-veil/`) adds The Veil stylesheet to `/join` at the edge. It changes
  only that page, passes everything else through, and falls back to Foundry's own page on any
  error or with the `VEIL_OFF` switch. Nothing is deployed yet; that needs the user's OK.
- **Small Pi stage fixes:** stage 33 builds the new ignore list before it replaces the old one and makes its new folders 0750; the sync check says "unknown" instead of "out of date" when Syncthing gives no completion figure; stage 34's header names `scale-revert` and the scale-revert scene log says "as imported" for grid scenes; the stage 2 test runs from a file; the docs and test comments match.
- **Sharper adventure maps, stage 34:** a stage script and a GM script put the corrected scene scales and the 2x maps in the real world,
  in steps that can each be checked and repeated (files, scale, switch, revert), with the maps and scene data prepared on the PC so
  no book content is in the repository (I-092). Tested in the ARM64 container and on a test server; the Pi run waits until after
  the G0 session.
- **Who uses what, written by the Pi (stage 35):** a Pi timer (every 4 hours and Sunday 23:00) asks the Pi dashboard for the usage report and pushes it as `Who uses what.md` to the vault repo with a deploy key made on the Pi, so the PM board's Who tab stays fresh without the PC. The stage takes one reading before it enables the timer and never touches another service. Tested against a real git repo and in the ARM64 container; not run on the Pi yet (item `who-uses-what-pi-job`).

### Obsidian

- **Campaign Atlas:** the GM vault gets two new canvases next to the Tarokka spread,
  `AI Tool/Atlas/Quests.canvas` (quest journals with the NPCs and scenes they link to) and
  `AI Tool/Atlas/Places.canvas` (scenes in one group per Foundry folder, arrows for links between
  them). Cards open the mirror notes. Cards you move, and cards and arrows you add, stay put when
  the canvases are rebuilt on the next export (the Atlas also keeps card colours and arrow
  labels; the Tarokka spread rebuilds its card text and colour, so keep notes on your own
  cards). Delete the marker card to take a canvas over (I-185).

### Release

- **The prep ritual skill ships with each release:** `foundry-prep-ritual.zip` is built in the release workflow, listed in SHA256SUMS.txt and attached to the release, and CI keeps it as an artifact, like the GM coach zip (I-164).

### Remote access

- **GM tool sets as remote connectors:** the dashboard serves `/mcp/core`, `/mcp/play`, `/mcp/prep`, `/mcp/build` and `/mcp/admin`, one path per tool set, so the same five sets can be added to Claude as custom connectors without the local installer. Off unless `FOUNDRY_AI_GM_CONNECTOR=on`; login is a Cloudflare Access Managed OAuth token for the GM application (`FOUNDRY_AI_GM_CONNECTOR_CONFIG` names its audience and, optionally, the allowed emails). Same tool budgets, same plan, confirm and undo. Tested on the test bridge only; nothing deployed (remote-gm-connector).

## v0.30.0 (released 2026-11-17): renown tools, one roll-request tool, one name for the actor and a single-file module

**Wire contracts:** changed, with fallbacks. Two new play tools, `get-renown` and `plan-renown-change`. `get-compendium-entry-full` leaves the tool list (the router still answers it for one release through `get-compendium-item`); `request-ability-check` and `request-attack-roll` stay as aliases of `request-player-rolls` for one release. Actor parameters are now `actor`, with the old names still accepted; `plan-scene-change` no longer takes `mood`. Two new player-set tools, `get-my-handouts` and `get-my-play-stats`, and a new GM route `GET /api/who-uses-what`. Roll requests now default `isPublic` to true. Bridge handlers now declare a kind; the unused `validateWritePermissions` query is removed, and no other method name, the module id or the socket channel changed.

### Module

- **actor-builder.ts split:** item use and NPC attack rolls moved to `actor-use.ts`, compendium spell and feature import to `actor-compendium-import.ts`; the builder file is now about 1,400 lines (was 2,241). No behaviour or wire change (backlog item big-file-splits).
- **Bridge handlers declare their kind:** every bridge handler is registered with a kind (`write`, `recordless-write` or `read`), and the write gate reads it from the handler table instead of three hand-kept lists, so a new handler cannot be left unclassified. `queries.ts` is split into `queries/<domain>.ts`. Method names and behaviour are unchanged.
- **The module ships as one bundled file:** `dist/main.js` now holds the whole module, built with
  esbuild, so it can use code from the shared package (the first four helpers, `asRecord`,
  `errorMessage`, `escapeHtml` and `newId`, no longer exist as copies). `sync-module.ps1 -Watch` now
  bundles on save and no longer checks types. Nothing changes for the GM or players.
- **The old permission path is gone:** `permissions.ts`, `transaction-manager.ts` and the unused creature-type search path in actor creation are deleted. The write gate and the GM gate were already doing the work. The actor quantity limit (10 by default) now sits next to the actor-creation code, and the data-access write functions refuse while "Allow Write Operations" is off with the write gate's own message. The unused `validateWritePermissions` query is removed. Undo of created actors and tokens still comes from the change journal.
- **player-rolls.ts split:** target resolution and roll formula/label helpers moved to `player-rolls-target.ts` and `player-rolls-format.ts`, taking the file from 1,640 to 1,252 lines. No behaviour or wire change (Backlog: big-file-splits).

### Docs

- **The Danish player wiki is all Danish:** the seven Foundry basics pages for players (the screen tour, worlds and joining, chat and dice, tokens, combat, measuring and templates, and the glossary) now have Danish versions under /da/player/foundry/, so the Danish player sidebar no longer mixes in English pages. The Danish twin check covers them, so a change to the English page asks for the Danish one too. The Danish GM side still shows the English Foundry basics.
- **GM D&D helper as a plugin:** the GM edition of the D&D helper is now `foundry-dnd-helper` in the `foundry-ai-tool-plugins` marketplace, synced from the same stub as the zip; the GM setup page (EN and DA) gains the plugin route.
- **"Not sure? Ask Claude" prompts:** the GM guides and the player make-a-character and overview
  pages end their main sections with a suggested question for the GM coach skill or the D&D helper,
  in English and Danish.
- **Roll buttons are an extra:** the player guide and cookbook now say you roll in Foundry as usual
  and the player page roll button is an optional shortcut.
- **Em dash sweep, foundry-core-ui skill:** the four reference pages under `.claude/skills/foundry-core-ui/` no longer use em dashes; the baseline is lowered.
- **Em dashes removed from `docs/design`, `docs/dev` and `deploy/`:** each was rewritten by meaning, as part of the em-dash sweep.
- **Send players their links:** a short GM page (with a Danish twin) on giving each player the player page address and their private My character link, and where the D&D helper address is (gm-send-player-links).
- **GM guides:** the Obsidian sync guide (English and Danish) has the three new ignore lines, the plugin setup page says the plugin arrives through the vault, and the Claude Desktop update note no longer claims what it did not.
- **Player cookbook is now ready-made requests for the D&D helper:** recipes grouped by moment (planning a character, levelling up, checking the sheet, rules questions), each with the request to type, what the helper does and a tip, in English and Danish. The old player page how-tos moved to a new page, Using the player page, which keeps the rule that the player page is an optional extra next to Foundry. The outdated line "Only the GM talks to Claude today" is gone.
- **Showcase site (built, not published):** a single landing page in `site/` that sells the tool to a GM who has never heard of it: what it does, the co-GM dashboard, the plan, confirm and Undo story, the player page, three install steps and the honest limits. The wiki workflow lays it over the Pages root and checks it for dead links, outside loads and campaign words. Nothing goes live until the repository variable `WIKI_PAGES` is set.

### Voice and recordings

- **Data folder audit:** README, help and comment lines now say the data folder (`FVTT_DATA_DIR`) first and `Documents` as the fallback. The voice-stack compose files fall back to `FoundrySessions` in `FVTT_DATA_DIR` too, and `.env.example` shows `C:/FoundryData`. The default picture folder of `plan-actor-image` is now `Foundry Art` in `FVTT_DATA_DIR` (Documents while it has not been moved; `FOUNDRY_AI_TOOL_IMAGE_ROOTS` still wins). Tests cover the Python `data_folder` copies and `Get-DataFolder`.
- **One data folder setting:** `FVTT_DATA_DIR` names the folder that holds FoundrySessions, FoundryRehearsals and FoundryNarration (and, by hand, FoundryDemo, VoiceBench and VoiceTest). The sessions folder, the rehearsal folder, the narration tool, the session-notes scripts and the voice stack all read it. A folder that has not been moved there yet still answers from `Documents\<name>`, and the older `FVTT_SESSIONS_DIR`, `FVTT_REHEARSAL_DIR` and `NARRATION_OUT_DIR` still win when set (backlog item data-folder-move, part 1).

### Orange Pi

- **Plan B, the campaign copy, the GPU lock and the module archive follow `FVTT_DATA_DIR`:** `C:\FoundryPlanB`, `C:\FoundryCampaign` and `C:\FoundryAI` (and `FoundryPlanB-drill2`) are read from one place, `Get-RootFolder` in `scripts/data-folder.ps1` (also `scripts/data-folder.mjs` and `rootFolder()` in the shared package). While a folder has not been moved under the data folder, the old `C:\<name>` still answers, so nothing changes until the move. The scene-restore default paths use the same rule (backlog item data-folder-roots, part 1; no folder is moved by this change).
- **Pi and ports lows swept:** stage 23's dry run names only the packages that have an install candidate and the recovery case (docker.io installed, no `docker` command) has a scenario; stage 24 treats a failing `ss` as a busy port, checks env lines with leading whitespace or an `export` prefix, and its missing-folder refusal gives the one-time command for the rehearsal folders; stage 25 has a scenario for a run that dies before any folder moved; stage 30 records every player host it installed so UNDO also removes a remote host that changed since; the template `deploy/Dockerfile` checks that the shared build emits and has its own ignore file for `tsbuildinfo`.
- **Hooks and tooling:** the Cloudflare `--apply` guard now joins lines only through a line continuation. The ports ratchet also scans `.yaml` files and Dockerfiles and skips only a timer's second argument; the Plan B port table no longer leaks loop variables into the scripts that load it; the rebuild drill checks `-HostPort` before the restore.
- **The Obsidian plugin follows the server (stage 33):** a new stage writes the release's plugin files (`main.js`, `manifest.json`, `styles.css`, never `data.json`) into the GM vault on the Pi, and Syncthing carries exactly those three files to the GM's PC, so the plugin updates with no hand step (restart Obsidian to load it). The vault's ignore list (stage 7, the sync guide, `setup-syncthing-pc.ps1`) lets exactly those files through. The stage is read-only with `CHECK=1`, tested against two real Syncthings in the ARM64 container, and not run on the Pi yet.

### Tools

- **Factions and renown (dnd5e 6.1):** new play tools `get-renown` (faction actors with ranks and members, and the renown that characters and groups hold, with the rank it reaches) and `plan-renown-change` (adjust or set an actor's renown with a faction, or put a member in a faction with a rank and role; plan, confirm and undo like the party tools, under the "AI Tool: Party (writes)" switch). Part 1 of D-146.
- **Clearer tool choices (look-alike-tools part 3):** fixed value lists (enums) for damage type, ability, skill, character kind, item type and item category; `plan-scene-change` no longer offers `mood` (use `plan-scene-mood`); `list-creatures-by-criteria` returns 50 by default (was 500 in the description, 100 in the handler); set labels like "(Build)" removed from tool descriptions; the old "v13" wording is gone from the quest tool; the TOOL-SETS table text and the "other 104" count are now checked by a test.
- **One name for "the actor":** every tool whose main input is one actor now calls the parameter `actor`. The old names (`identifier`, `characterIdentifier`, `actorIdentifier`, `actorName`, `targetPlayer`, `character`) are still accepted and renamed by the tool router, so the dashboard and saved prompts keep working. `list-scenes` takes `activeOnly` (was `include_active_only`) and `switch-scene` takes `scene` (was `scene_identifier`), both with the old names accepted. Both scene tools now report errors as errors instead of returning `{success:false}`.
- **One tool for reading a compendium entry:** `get-compendium-entry-full` (Build) is folded into `get-compendium-item` (Core), which already returns the full stat block with items and effects, or a lighter one with `compact`. The old name still works for one release: the tool router answers it through `get-compendium-item` and renames `entryId` to `itemId`, but it no longer shows in the tool list.
- **One tool to ask a player to roll:** `request-player-rolls` now covers ability checks, skills, saves and attacks (the attack request keeps the rules check). `request-ability-check` and `request-attack-roll` stay as aliases for one release; their descriptions say to use `request-player-rolls`. The aliases now reply "Roll request sent successfully!" and refuse a DC outside 1 to 99, like the main tool (backlog item one-player-roll-tool).

### Dashboard

- **Em dashes removed from the co-GM dashboard package:** comments, docs and test titles in `packages/cogm-dashboard` now use commas, colons and new sentences, and the em-dash baseline is lowered to match. No behavior change.
- **Dashboard lib files use kebab-case names:** the 36 camelCase files in the dashboard's `web/src/lib` are renamed (`liveStrip.ts` is now `live-strip.ts`) to match the rest of the repo; only the file names and their imports change, no behaviour. Seven exports only used in their own file are no longer exported.
- **Stylesheet split:** the old 2,400-line `styles.css` is now `base.css`, `tools.css` and `changes.css`, imported in the same order, so the page looks the same.
- **No more committed story screenshots:** the 363 story PNGs, the `visual-baselines` workflow
  and the `visual:baselines` and `test:visual:update` commands are gone. A restyle changes no
  binary file: CI renders main and the PR head and the artifact `dashboard-visual-diff` shows
  what changed; the review note carries one `visual: accepted` line.

### Tests

- **Test harness, dnd5e tools folder:** the three `tools/dnd5e` tests call the shared `makeTools` directly through thin helpers instead of local `makeTools` factories; the harness ratchet falls to 19 own `makeTools`.
- **Test harness, server root folder:** seven root test files that built their own logger stub (change history, change summary fixture, event pump, event pump gaps, play log pump, usage log, usage pump) use the shared `makeLogger()`; the harness ratchet falls to 31 own logger stubs. The change journal pump and Foundry connector tests stay out (bridge link paths need an Opus review).
- **Test harness, utils folder:** `utils/system-detection.test.ts` uses the shared logger stub; the harness ratchet falls to 38 own logger stubs.
- **The test kit runs once a day on its own:** `scripts/test-kit/register-nightly.ps1` now registers a Windows task that starts 10 minutes after each logon and at 12:00 (this PC is not on all night) and runs `kit-run.mjs --daily`, which does nothing when a run already finished that day. It uses test server B's lock, so lanes on server A are never stopped, and a lane holding B only makes it record a skipped run.
- **The planner sees the result:** `backlog.mjs status --planner` prints a "Nightly kit" line from `last-run.json` (result, age, failing scenarios, a STALE flag after 36 hours).
- **Shared tool harness, tools folder:** twelve tool test files in the server use `make-tool-harness.ts` instead of their own logger stub and `makeTools` (harness ratchet: 20 logger stubs, 7 makeTools).
- **Two-sided dashboard story shots (step 1, not yet a gate):** each dashboard visual shard also builds the base (main) Storybook in a second folder, renders every photographed story from both sides in the same container and compares them. A new `dashboard-visual-diff` artifact (`visual-diff.json`, a before / after / diff page and the PNGs) and a job summary list the changed, added and removed stories. The committed baselines and their comparison still decide the check; the new render never turns CI red.

### Fixes

- **Test kit no longer hangs CI:** `kit:test` has a per-test timeout, and the sync-watch build test lets go of its child pipes so a leftover esbuild cannot keep the run alive.
- **Story shots report:** a story shard that times out or crashes now lists the stories it never reached as "not rendered" instead of leaving them out. Tests cover the dashboard-e2e shard names in the merge gate, and ARCHITECTURE.md names the standalone `addActorsToScene` handler.
- **Player connector logins:** a tag listed in both `audience` and `appAudience` is now dropped from `appAudience` with a warning, and a valid app login gets "try again" (503) instead of "check your login" (401) when only the app keys could not be fetched.
- **MCP tools lows sweep:** `get-my-play-stats` now says the stats of this world are not available (the bridge has not loaded it yet) instead of "No play stats yet."; `usage:calls` shows the stale-connector hint also when the log is not empty; unused exports removed in the tool-set and wrapper-registry code; a player test pins that `get-player-skill-guide` ignores an injected `skill` argument; the tool-size figures in the tool sets page match the current tools.
- **Merge runner small fixes:** it starts main's CI again every 16 minutes while a main tip still has no usable run, a PR that reads merged is closed without passing main's tip as the commit, a lock file that vanishes during the staleness check no longer throws, and the header says a change to the restart contract needs a manual task start (item lows-process-1115).
- **More test cover for small gaps:** a test for the Obsidian update notice (show, hide, click), a check that the client header and the player extension user-agent match what the shared code reads, a guard against a page-named PNG inside the story baselines, and a case for a newest progress line that is not merged.
- **Roll requests no longer stall on a public/private question:** `request-player-rolls`,
  `request-ability-check` and `request-attack-roll` now default `isPublic` to true (visible to all;
  pass false for target player and GM only), and `request-player-rolls` drops the
  `userConfirmedVisibility` parameter. A client that still sends it is accepted and the value is
  ignored (one-player-roll-tool, first part; the fold of the three tools waits for usage data).
- **The merge runner brings a lane branch up to date itself:** when the gate refuses a ready PR only because it is behind main (a clean conflict, or the lockfile moved on main), the runner merges `aitool/main` into the branch, pushes it and writes a new ready line for the new head, so the review carries by patch id and the PR no longer waits hours for its lane. A real conflict, a lockfile that would still change, a fork or draft PR, or a head that is already a runner refresh commit stay refusals (runner-merges-main).
- **The merge runner no longer closes an item too early:** when an item's done-when names a tag, a publish, a ruleset change or the user's OK, a merge now leaves it open with a progress line instead of moving it to done, as it already did for Pi runs (runner-no-early-close).
- **Merge runner: no wait for main's running CI when the PR was tested on main's tip:** while main's
  newest CI run is still going and the run before it passed, the runner now gates a ready PR at once
  when that PR's green CI ran on top of main's current tip (its head contains the tip, or a green
  pull request run was created after the tip commit). A red main still stops the runner, and the gate
  still reads main itself.
- **CodeQL shell-command finding in the Pi stage safety test:** the test now runs its bash script from a temp file instead of a `bash -c` string built from the node path (backlog item security-alerts-nov).
- **Security alerts (npm and CodeQL):** zod moves to 4.6.7 (the memory exhaustion advisory has no 3.x fix), minimatch to 11 and katex to 0.18 through overrides, so `npm audit` reports nothing. The two CodeQL findings in test code are rewritten so the scanner can see the guards.
- **Python dependency alerts closed:** the optional transcriber extras and the narrator voice lock move to torch 2.14.1 (cu130 index, because the cu128 index stops at 2.11), transformers 5.23.0 and accelerate 1.15.0, which clears the Dependabot alerts for torch, transformers and accelerate (Backlog `security-pip-alerts`).
- **Server test harness, tools batch 1:** 18 small tool test files use the shared `make-tool-harness.ts` instead of their own logger stub and `makeTools`; the harness ratchet baseline drops to 39 logger stubs and 22 `makeTools` copies (test-only).
- **Dashboard shares its small helpers:** the co-GM dashboard now uses the one `isRecord`, `asRecord` and `errorMessage` from the shared package instead of about fourteen local copies. No behaviour change you would see (backlog item shared-util-dedupe, dashboard part).
- **Shared helpers in the MCP server:** the scene tools and the connection retry now use the one shared `errorMessage` and `sleep` instead of their own copies (Backlog item shared-util-dedupe). An error that is not an Error object now shows its text in a scene error instead of "Unknown error".
- **Merge gate checks the dashboard visual diff:** `lane-merge` reads the `dashboard-visual-diff` artifact of the head run and refuses a PR whose story shots differ from main until its review note for that head carries `visual: accepted <n> <hash>`. No diff, a skipped visual job or no report job needs no line; a missing artifact, a report for another head or a stale line refuses. The `lane` skill says how to write the line.

### Obsidian

- **A stale mirror or player vault now shows in the pre-flight:** the Obsidian line warns when the Foundry mirror has not finished a cycle for ten minutes while Foundry is connected, when its last cycle failed, or when it is off because it failed. The dashboard pre-flight gets a "Player vaults up to date" line that warns when a player's vault was not written or no clean pass ran for ten minutes while Foundry is connected. Nobody had to open `_status.md` before to find out.
- **Sync check on the Pi:** `scripts/pi/remote/sync-check.sh` is a read-only report of what each PC holds of each vault folder and when it was last seen. It warns about a PC that never connected or holds less than everything (still catching up, or out of date while its PC is off). `STRICT=1` makes a warning exit 1.

### Player connector

- **Handouts, recap, quests and play stats for a player's own Claude:** the player set gains `get-my-handouts` (the handouts the GM revealed to that player, newest first, with text; `kind` picks the recap, quests or other handouts) and `get-my-play-stats` (the play stats of the player's own characters and the campaign totals). The dashboard answers both with the filters the player page and My character already use: only revealed pages, nothing meant for another player, public rolls only, no hidden creatures, true names, enemy HP or GM notes. The player set budget is raised from 2,500 to 3,100 characters for them. The player cookbook and the D&D helper guide (English and Danish) have requests for them (Backlog player-tools-handouts-recap-stats).

### Session notes

- **Recap inbox for a cloud routine (off by default):** with `FVTT_RECAP_INBOX` set, each notes pass
  copies the timeline text of consented sessions to a private inbox repo and takes finished notes
  back, so a scheduled cloud routine can write the Monday notes while the PC is off. Audio stays on
  the PC. Setup and routine prompt in `tools/session-notes/ROUTINE.md` (I-132).

### Process

- **The merge runner needs no oversight:** at "merge train full" it skips the PRs that count toward
  the train and merges the others, then queues for test server A's lock, runs `live:roundtrip`
  (plus `live:sweep` when module or tool sources changed) on main and resets the train itself; on
  red it posts a bisect hint in #pr-log and stops. An item can hold one ready line per PR, so a
  merge never removes another PR's ready line, and `backlog.mjs progress` refuses text that says a
  PR is ready without `--ready`.

### Usage

- **Who uses what:** the bridge now writes the tool call log itself, so each line says who made the
  call (the GM, or a player's Foundry user id from the verified login) and, for a skill guide, which
  skill and stub revision. It keeps which version of the connector, the player helper, the Obsidian
  plugin (a random install id per PC) and the Claude app each person runs, and a GM-only report
  (`GET /api/who-uses-what`, `node scripts/who-uses-what.mjs`) joins it with the dashboard and Foundry
  control use, the tools never called and the error rate per tool. Counts only: never typed text,
  tool arguments or results (D-146; item `who-uses-what`, closes `real-tool-usage`). The call log
  is now written by the bridge, so it sits where the bridge runs (the Pi when the connectors point
  there): `npm run usage:calls -- --pi` reads it, and the dashboard's own background reads are
  filed as the dashboard, not as the GM's Claude.

## v0.29.2 (released 2026-11-16): skills served by the table, opt-in client updates and a Pi cutover that ignores Tailscale

**Wire contracts:** additive only. Two new read-only tools, `get-skill-guide` (core set) and `get-player-skill-guide` (player set). No bridge handler, module id or socket channel changed.

### Installer

- **Opt-in automatic update of the GM client (layer 3):** `client-update.ps1` ships with the
  installer and is started by the tunnel logon task. It stays off until `-Action Enable` creates
  `autoupdate.on`. When on, it reads the table's version through the tunnel (`wrapper_status`),
  and only if the table is newer and Claude Desktop is closed it downloads that release's
  installer from GitHub, checks it against `SHA256SUMS.txt`, installs silently with the stored token
  kept, and restores the old files if the installer fails. One line per run goes to `update.log`
  (item client-autoupdate).

### Skills

- **Thin skills:** the GM coach and D&D helper skills you upload to claude.ai are now small stubs. Their
  rules and reference pages are served by the table's server through the read-only tools
  `get-skill-guide` (core set; GM coach and GM D&D helper) and `get-player-skill-guide` (player
  set; the player edition only), so a server update changes them and nobody uploads a zip again.
  A stub that is older than the server's gets one "Update available" line with the zip to upload.
  The zips (`foundry-gm-coach.zip`, `foundry-dnd-helper.zip`, `foundry-dnd-helper-player.zip`) are
  now stubs and are release files; `--full` on the build scripts still builds the old full zips.
  The core tool set budget rises from 18,500 to 19,500 characters for the new tool.
- **Plugin install (Pro and Max):** the GM coach and the player helper also ship as plugins in the
  public marketplace `Gnuminator/foundry-ai-tool-plugins` (stubs only, synced from the same sources
  as the zips with `node scripts/sync-skill-plugins.mjs <repo>`). Free accounts keep the zip.

### Tests

- **Undo confirm contrast:** the live strip's destructive Undo confirm is now checked for 4.5:1 contrast under The Veil with `?scheme=light` (lows sweep, Foundry module).
- **Handouts tests use the shared logger stub:** the three test files in `handouts/` build their logger
  with `makeLogger()` instead of their own copy, lowering the harness ratchet baseline by three
  (server-harness-folders).
- **Tarokka and session-notes tests use the shared logger stub:** the two service tests build their
  logger with `makeLogger()` instead of their own copy, lowering the harness ratchet baseline by two
  (server-harness-folders).
- **Harness lows swept:** the shared tool stubs use the tools' own default mirror settings and a
  well-formed wrapper status, and the harness ratchet also counts copies named `makeXTools` (three
  more files, so the `makeTools` baseline reads 31) (tests-lows-harness).

### Fixes

- **Merge runner no longer skips a finished PR silently:** an open, non-draft PR with CI green on
  its head and a Merge review note for that head, but no ready line on its Backlog item, now shows
  in its own section of `backlog.mjs status --planner` and is posted once to #pr-log, with the
  command that writes the ready line. The runner still never writes a ready line itself.
- **Pi cutover (stage 24):** the port wait and the port checks ignore listeners on the Pi's own tailscale interface (Tailscale serve holds 3000 and 31414 there for good), so `MODE=cutover` no longer rolls back on them. Values wholly wrapped in double quotes with a safe inside (as stages 5 and 7 write them) pass the env check. Stage 5's tailnet check reads the `%tailscale0` scope, and the README says how to make the rehearsal data folders.

## v0.29.1 (released 2026-11-15): patch for the Pi image build, security alerts and the Actor Studio session 0 guards

**Wire contracts:** unchanged. No tool, bridge handler, module id or socket channel changed.

### Fixes

- **Security alerts, npm side:** lockfile bumps for hono, @hono/node-server, undici, fast-uri,
  ip-address, body-parser, qs, esbuild, markdown-it, sanitize-html, smol-toml, moment and the wiki's
  astro. The zod 3 memory alert stays open until a separate zod 4 move. The test mock's
  `setProperty` now refuses `__proto__` paths.
- **Security alerts, narration voice lock:** pillow 13, transformers 5.10, diffusers 0.38, filelock 4.2.1,
  certifi, safetensors 0.8 and setuptools 81 in `requirements-voice.lock.txt`. Checked with a fresh
  environment, the narration tests and a real GPU render of the welcome script.

### Orange Pi

- **Stage 23 and the Pi images build on a real Pi:** the first real run (2026-11-15) failed twice. On Debian 13 `docker.io` only recommends `docker-cli`, so there was no `docker` command; stage 23 now installs `docker-cli` too. The image build then failed with "Cannot find module '@gnuminator/shared'": the Pi checkout holds a `tsbuildinfo` from the host build while `dist` is left out of the image context, so TypeScript called `shared` up to date and wrote nothing. `deploy/pi/Dockerfile.dockerignore` now leaves `tsbuildinfo` files out and the Dockerfile fails early if `shared/dist` is missing. The container test now models Debian 13's split package, so it catches a missing `docker-cli`.
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.13`:** adds the subclass guard (a subclass picked for a queued level-up is remembered, with a banner on the sheet to add it), the choice guards (a question before Next or Complete with an open counter, a warning when the character name is the player name, one box at a time) and the level-up hit point fixes. The stage's downgrade-guard tests now use `aitool.14` as the "newer installed build".

### Module

- **Actor Studio 2.10.5-aitool.13 (fork):** three guards for session 0. Create Character now makes
  the new character the player's own, so the User Configuration step is no longer needed. A level-up
  that is closed before the subclass is added leaves a bar on the sheet ("Add the subclass"), instead
  of a silent level 3 without features. Next and Complete ask before they skip an open **Chosen x of
  y** or **Select N more** choice (with a Continue anyway button), Create Character asks when the name
  is still the player's name, and skills the background already gives are marked in the species skill
  step. The player guide is updated to match; stage 13 pins the new build in a follow-up once the
  .13 release exists (items studio-quiet-start, studio-subclass-guard, studio-choice-guards).

## v0.29.0 (released 2026-11-15): sign-in by email through a web address, one shared port table, actor pictures, Pi and CI gate fixes

**Wire contracts:** additive only. The module id, socket channel (`foundry-mcp-bridge`) and settings namespace are unchanged, and no existing tool or bridge handler was renamed. New: the bridge handlers `uploadActorImage` and `planPcCreation` (both in the write gate), new tools such as `plan-actor-image` (the bridge now serves 107 tools in six sets), and for the remote player connector a new auth path: `/mcp/player` on the dashboard also accepts the Cloudflare Access app token of the new "Player remote" application (checked against its own `appAudience`, the verified email mapped to one non-GM Foundry user through `emailPlayers`; a GM or unlisted email gets a bare 403). The player config file gains `appAudience`, `emailPlayers` and `remoteEndpoint`; the existing service-token path and the five read-only player tools are unchanged.

### Tools

- **Pictures for actors:** new Build tool `plan-actor-image` plans a new portrait and/or token picture for an actor from a PNG, JPG or WebP file (up to 5 MB) in an allowed folder on the GM's PC (`FOUNDRY_AI_TOOL_IMAGE_ROOTS`, default `Documents\Foundry Art`). The file goes into the world's `assets/ai-art/<actor>` folder, apply confirms, and undo puts the old picture paths back. New switch "AI Tool: Actor images (writes)". Players still use `/me` (Backlog `claude-actor-portrait`).
- **Tool usage report:** `usage:calls` and the weekly check now say so when the tool call log is empty because a Claude Desktop connector runs a server build from before call logging existed (the five Desktop connectors on the PC run the 6 Oct build, which is why the log has been empty; the fix there is a new connector build plus `repoint-connectors.ps1`). The weekly line reads "1 call", "last 1 day" and "all days", ranks worst tools by error count, `--pi` with `--dir` is refused, and an unreadable log no longer stops the weekly check (Backlog `tool-usage-lows`).

### Docs

- **Actor Studio equipment tab:** the player skill and the foundry-modules notes now say the dark gold tiles and the "Select focus" pick must be clicked, that 75% is not done, and that Confirm appears at 100% (Backlog `actor-studio-ebbe-bugs`).
- **Test kit doc counts:** TEST-KIT.md now names server C as a kit target, says `monsters-matrix` has no
  `order`, counts 29 monster traits and notes the `foundry-pi` fallback host; the usage-log and
  link-reliability design docs no longer carry a stale tool count or the removed all-branches CI trigger,
  and the brand brief says the README banner is already wired.
- **`tools/` READMEs:** the session pipeline drops segments under 0.1 s (not 200 ms); `-NoHotwords`
  cancels `-Hotwords`.
- **Loot guide:** picture order in step 3, Split and welcome-card wording, the step 7 done-when and the
  Danish icon word.
- **Giving out loot with Item Piles:** a GM guide with pictures (English and Danish) for making a loot pile, adding items and coins, letting players take them, splitting the coins, and fixing a pile that will not open. It also says plainly that the dashboard Loot window is read-only (gm-loot-guide).
- **One-time setups for the GM:** each one-time setup now has its own short page, in English and
  Danish, with a "done when it looks like this" line and what to do if it fails: the dashboard,
  the GM coach, your vault on your PC (Obsidian and Syncthing, pairing with the server end to end),
  the Obsidian plugin and the TV at the table. The Claude Desktop page gained the same ending, the free-plan
  note and the get-preflight check. The long pages link to them, and the GM guides overview and the
  wiki sidebar list them under "One-time setups" (Backlog item gm-onetime-setups).
- **GM setup pages:** the Syncthing page says the yellow bar may show a device ID instead of foundry-pi and how to check it is the server; the Obsidian plugin page says the Cloudflare values go only to an https address; the dashboard page explains the GM token link when GM buttons are refused (Backlog `gm-setup-lows`).
- **Actor Studio in the foundry-modules skill:** the version table and the reference page name `2.10.5-aitool.12` and its edition filter, and say the Pi stays on `.10` until stage 13 runs again (Backlog `skill-studio-version`, `studio-skill-version-5`).
- **Docs ledger sweep:** the rename section and the Syncthing router note in the Obsidian guides (English and Danish) use plainer words, the Danish loot guide names the same icon as the English one, the Cloudflare Access notes say the setup is live, the test kit and Pi pages point to the right page by name, and the tool reference now removes stray pages, reports a missing folder clearly and shows the player set's entry as plain text.
- **Player D&D helper guide, ready to send:** the guide now starts from a computer without Claude Desktop and has a download step with direct links to `foundry-player.mcpb` and `foundry-dnd-helper-player.zip` (always the newest release). The menu paths follow Claude Desktop today: Settings, Desktop, Extensions for the extension and Settings, Customize, Skills for the skill. The newest release now carries the player skill zip rebuilt after the end-to-end fixes, and its SHA256SUMS.txt lists both player files.
- **Player guide:** installing the helper is now: install Claude Desktop, open My character, Download my helper, double-click the file, restart (English and Danish).
- **Your vault on your PC:** the setup guide (English and Danish) now names the real folders (`Campaigns`, then your world),
  gives the first seven characters of the server's ID to check, says the first connection can take a few minutes, and says
  plainly that deleting a note in Obsidian deletes it on the server too.
- **README demo plays inline:** the README shows the 1080p60 demo clip as a GitHub video
  attachment in place of the old GIF, so it plays on the repository page. No video file is
  committed to the repo.
- **The dashboard guide split into pages:** `docs/gm/dashboard.md` (and its Danish twin) is now a short index over four pages: views and header, the panels, the confirm window with the Tool Runner and drawers, and the player pages with Obsidian. The text moved as it was, and every old section link still lands on the index and points on. `TEST-KIT.md` was already split in the PI-SETUP change.
- **PI-SETUP and TEST-KIT split into pages:** `docs/dev/PI-SETUP.md` and `docs/dev/TEST-KIT.md` are now short indexes over pages in `docs/dev/pi/` and `docs/dev/test-kit/`. The text moved as it was, and every old section link still lands on the index and points on. The scenario table that `npm run docs:kit` writes now sits in `docs/dev/test-kit/scenarios.md`.
- **Obsidian sync guide, four steps clarified (English and Danish):** step 2 says the PowerShell window goes quiet and stays open, what to do if no browser opens, and that Syncthing may open router ports until NAT traversal is off; step 4 matches Syncthing's Ignore Patterns tab; step 6 starts in a new PowerShell window and ends by double-clicking the new shortcut.
- **Obsidian vault guide, "Can I rename things?" (English and Danish):** renaming in Foundry is free and the vault follows by itself; the AI Tool folder is not to be renamed or edited; Prep and Home are the GM's own.
- **Tool reference split per set:** `npm run docs:tools` now writes one page per tool set in
  `docs/reference/tools/` (core, play, prep, build, admin, player) and keeps
  `docs/reference/tools.md` as a short index linking to them. A test fails when any page is stale or
  an unexpected file sits in the folder. The em-dash baseline no longer stores a total; it computes
  it from the per-file counts.

### Process

- **The advisor is dropped for every lane:** the lane skill no longer asks for an advisor call, its
  word budget goes from 1,905 to 1,889 and a test fails if the lane skill names the advisor again.
  `usage:week` and the weekly check note stop counting and printing advisor calls (advisor-drop).
- **The Done list moves out of the Backlog:** merged items are written to the vault note `Backlog done.md`, so `Backlog.md` holds open work only. The planner skill says so and a test in `scripts/planner-wake.test.mjs` fails if a skill, hook or script tells a writer to use `## Done` in `Backlog.md` (backlog-done-out).
- **Backlog guard closes two shell gaps:** a lane's `python` or `node` one-liner that opens `Backlog.md` for writing, and a `git commit -a`, `git add -A`, `git add .` or `git add <directory>` in the vault (which would take `Backlog.md` along), are refused with the `backlog.mjs` command. Naming other files (`git add Waiting.md`) stays allowed (Backlog `backlog-guard-shell`).
- **Cloudflare changes need the user's OK in the app:** a hook makes the app ask before any Cloudflare connector call that writes or cannot be read as GET-only; reads run freely. A `cloudflare-work` skill describes how a change is proposed and logged, and `scripts/cloudflare-compare.mjs` reports drift against an expected state kept outside the repo.
- **Lanes ask the user through the question tool:** the lane, planner and Pi skills now say every OK, pick or value goes through `AskUserQuestion` in that turn, never prose or a relay via the planner (item `lane-ask-rule`).
- **Lows ledgers are counted:** `backlog.mjs status --planner` lists every Lows ledger over 10 lines with its count and how many lines are older than a month. A sweep stays a planner call.
- **Process lows swept:** `backlog.mjs` aborts a rebase a killed run left in the vault, and a retried `done` prints its line once; `isMerged` ignores "main merged at" and reads `PR#5 merged`; `review-note.mjs` shows the real git error when a push fails; the planner ledger count skips folders and impossible dates and `newestNote` reads the last `Head reviewed` line; guard-backlog sees `$VAULT/sub` paths and names every git sweep it denies; guard-cloudflare asks on computed headers or body values and on method-override headers; a new test checks every guard hook is registered under `PreToolUse`; the Done-section scan covers `.claude/agents` and all of `scripts/`; the line ratchet says when `--update` left a grown file over its baseline; the Chromium install step gets `timeout -k`, a 35 minute cap and a launch check from the dashboard workspace.
- **Merge runner:** `scripts/merge-runner.mjs` merges PRs whose Backlog progress line says ready
  (`backlog.mjs progress <id> --ready <PR> --head <sha> --review <note>`) through main's copy of the
  merge gate with `--wait-ci`, one at a time, in its own built checkout. A merge marks the item
  done; a refusal becomes the item's progress line and one #pr-log line. It stops with one line at
  the merge train limit and when main is red, never runs `live:roundtrip`, and a lock file keeps a
  second copy from running. `scripts/register-merge-runner.ps1` starts it at logon (D-140, D-141;
  item merge-runner).
- **No standing planner:** the planner skill loses its Waking, Merges and successor steps (a short
  Train part stays) and its word budget drops from 1,422 to 1,190; `planner-wake.mjs` loses its
  "start a fresh planner" exit 3. A test keeps both out (D-141).
- **Planner texts match the merge runner:** the planner skill reads state with `backlog.mjs status --planner` and is shorter (word budget 1,190 to 1,169); the "no standing planner" test also fails if the skill brings back `gh pr list` or drops `--planner`.
- **Review lows go into a ledger:** a low is fixed in the fix round when there is one, otherwise it becomes one line in the vault `Lows/<area>.md` instead of a Backlog item; a lows PR files no new lows. The lane skill, the review agents and CLAUDE.md say the same.
- **Shorter planner handover and no lane cap:** the planner handover note is at most 150 words under three headings, the "at most 3 lanes" line is gone, and usage pace is information only. Both skill word budgets are lowered.
- **A review carries over when the patch did not change:** when no review note names the PR head,
  the merge gate compares the PR's own patch (`git patch-id --verbatim` of the diff from the merge
  base with main) at each reviewed commit and at the head. The same patch, as after a clean merge
  of main or a rebase without changes, carries the verdicts, and the gate output and the merge
  train note say `verdict carried from <sha>`. A conflict resolution, any changed line (whitespace
  counts) or any git error refuses as before (item review-carry-over).
- **One helper writes review notes:** `node scripts/review-note.mjs <PR> --verdict merge|fixes|no --model opus|sonnet --body <file>` reads the head sha, names the note the way the merge gate reads it, writes the `Head reviewed:` and verdict lines, checks them with the gate's parser and pushes the vault note. It refuses a Sonnet note on a risky PR, and the two merge gate refusals for a missing counting note print the helper command. The API review runner (`scripts/review-runner/`) is removed.
- **Every review-note refusal of the merge gate prints the helper command:** a malformed note, a short sha, no note for the head, a carry that did not hold, a Sonnet-only note on a risky PR and an unreadable or missing vault each end with `node scripts/review-note.mjs <PR> --verdict ... --body <file>`, the PR number filled in. Only the "every review must say Merge" veto stays without it (the reviewer's call). A test walks each refusal text.
- **Review severity rule:** a missing or bypassed guard, a wrong condition, or two sides of a contract that disagree is now at least Medium in the three review agents and the lane review checklist, and a test fails when a review agent lacks the line.
- **Weekly usage report is numbers only:** `npm run usage:week` prints the weekly percent per day and the weekly points per merged product PR. The startup, sessions-a-day and tokens-per-PR targets and their ok/over flags are gone from the report, `Weekly check.md` and `Usage now.md`; pace is information only (item `weekly-check`).

### Dashboard

- **`app.ts` is wiring only:** the feed handlers, world refresh, player stream broadcasts and the
  Recorder and Play log dots moved into `src/live-state.ts` behind accessors, so `app.ts` went from
  512 to 193 lines with no change in behaviour. A line ratchet keeps it under 300 and from growing
  (Fable review pick R8, item `app-live-state-split`).
- **Dashboard code tidy (no change for users):** the page and static-file routes and the read side of the API (health, state, streams, theme) moved out of `app.ts` into `src/routes/`; the inline route count in the ratchet went from 25 to 12.
- **Dashboard code tidy (no change for users):** the control, switches, pre-flight, tool and live-sweep API routes moved out of `app.ts` into `src/routes/`; the inline route count in the ratchet went from 12 to 4.
- **Dashboard code tidy (no change for users):** the Cloudflare Access sign-in check, the GM-only guard and the remaining feature routes (Open in Foundry, usage log, handout seen log, player connector, My character, storage space, versions, help, session notes) moved out of `app.ts` into `src/routes/`, and the dashboard's types into `src/dashboard-types.ts`. The middleware order is unchanged; the inline route count in the ratchet went from 4 to 3.
- **Route ratchet for `app.ts`:** a test counts the inline `app.<method>(` calls in the dashboard's `app.ts` and fails when the number goes up, (routes and middleware), so new endpoints go in a routes module instead (pick R8).
- **Spell attacks in the Attack form:** the form now lists cantrips and prepared spells that have an
  attack activity (Toll the Dead, Eldritch Blast, Guiding Bolt) next to the weapons, and rolls them
  through the same use-item attack. `search-character-items` marks weapons and spells that can be
  rolled as an attack with `hasAttack` (backlog item attack-form-spell-attacks).
- **Browser test mocks follow the real routes:** the dashboard's e2e fakes for pre-flight, switches, space, GM page, player names, player links, features and theme are typed from the response types the routes themselves answer with (`src/api-bodies.ts`), so a route that changes its answer breaks the spec at type check instead of the page live. Mocks that had already drifted (pre-flight versions and scan rows, switches `ready`/`changed`/`failed`, theme list, space reason, link dates) are fixed.
- **Outdated client notice:** the GM's Claude Desktop connectors, the player extension and the
  Obsidian plugin now report their version, and the table compares it with the version the Pi
  runs. An older piece gets one line in a tool answer (at most every six hours), a banner in
  Danish and English on the GM dashboard or the player's My character page, and a row in the new
  Clients list of the Versions panel; the Obsidian plugin shows it in the status bar. Nothing
  installs by itself (item client-updates, layer 2).
- **Player extension version:** the player extension now follows the release number.
- **Code polish:** exports that only their own file used are no longer exported, the naming rule
  ("co-GM" in prose, `cogm` in ids, paths, packages and environment variables) is written in the
  architecture doc, and "legacy" in the dashboard server now means only the retired `/legacy/`
  address (code-polish-notes).
- **Glance view, Party rows:** name and HP sit in two columns (`1fr auto`) instead of sharing the Fight row grid, so HP is right-aligned at 390 px and 1440 px.
- **Glance view tests:** a fake-clock spec covers the "Old" marker after 45 s, "showing the last answer" after a failed re-read, and the 15 s refresh of Party and Scene.
- **Scene mood panel:** the pending refocus is dropped when the mood list changes again before it matches, and is typed as the moods list.
- **Table at a glance:** Live views now has a read-only page with the party's hit points and
  conditions, the fight in turn order with the current turn, and the current scene, each showing how
  fresh it is and refreshing on its own. GM only (item dashboard-glance-view).
- **Player portraits, small fixes:** the "My character" upload control also hides when Allow Write Operations is off (the flag is cached for 20 seconds in `/api/me`); "Use the picture for" comes before the Upload button in tab order, the result note stays visible when the box hides, and the picture-for list keeps the field's font size. The Player portraits switch hint now mentions placed tokens.
- **App route ratchet:** the comment stripper skips strings, so a `/*` or `//` inside a string no longer hides a route from the count.
- **Old stylesheets bundled:** `styles.css` and `moments.css` moved from `public/` into `web/src/styles/`, with the shared themes imported after them in one bundled stylesheet, so the cascade order is unchanged and the page makes one stylesheet request instead of five. The player pages keep linking `public/themes/`.
- **Player portraits, follow-ups:** the upload button on the player page hides when the "Player
  portraits" switch is off, its two lists have visible labels and a 2.25rem height, and a player's
  folder is now `assets/players/<name>-<user id>` so two users never share one. The module query
  refuses when the switch is off, and a "Portrait and token" change also updates the tokens
  already placed on scenes, as a second change with its own Undo. The GM features page (en, da) and the
  player guide list the switch and these behaviours.
- **Download my helper:** the player's own `/me` page has a button that hands them a ready `foundry-player.mcpb` made for them, with their own endpoint, Client ID and Client Secret already inside (no form to paste into). It is built per request, never stored or logged, sent with `Cache-Control: no-store`, and only to the logged-in player for their own pair (404 for a player with no pair). The generic file and the paste route stay as the fallback. `npm run player-preset -- --player <name>` makes the same file by hand from the connector config (Backlog `player-preset-download`).
- **Attack form polish:** the weapons list no longer waits for the spell read, and when spells cannot
  be read the form says "Spells could not be read." instead of staying silent. The weapon list also
  skips an item marked `hasAttack: false` (the module does not send that yet), and the empty button reads "Pick a weapon or spell"
  (backlog item pr929-lows).

### Fixes

- **A spell with no slot no longer says "Attack sent":** `use-item` on a leveled slot spell now casts into the lowest higher slot when the slot at its level is empty, and refuses (nothing used or rolled) when no slot at that level or above is left, so the Attack form no longer toasts a cast Foundry would have dropped. A spell with an unknown level in the Attack form's list has no level suffix (Backlog `attack-form-no-slot`, `pr929-lows-67`).
- **One "merged" test in the Backlog tool:** `claim`, `status` and the Pi list flag now share one function that reads the newest progress line by date and counts only "PR #n merged" or "merged at" (not "main merged" or "merges only after"). `backlog.mjs done` writes the merge commit from GitHub instead of the PR head, and the merge runner no longer closes a merged item that still has a Pi run or a Waiting blocker.
- **Link toasts for the other GMs:** when the link went up, down and up quickly, an older write
  settling late could make the bridge user's browser skip telling the other GMs that the link
  was lost again (938 review L1).
- **CI survives a short DNS failure when installing Chromium:** the dashboard browser test job retries the Playwright install with backoff, falls back to installing without apt, caches the browser download, and launches Chromium once from the dashboard workspace so a missing library fails the install step (`ci-chromium-dns`).
- **Start alert for a Cloudflare allow entry:** the session start hook now prints one line when
  `permissions.allow` in the main checkout's `.claude/settings.local.json` (or, in a lane, the
  worktree's own) holds an entry ending in `__execute` (the Cloudflare connector tool that can change
  the live setup) or allowing that whole connector, so an "always allow" click cannot sit there
  unnoticed. Silent when a file is missing or unreadable; other entries are never printed.
- **Connector installer finds the Claude Desktop config current Desktop reads:** the Store build
  of Claude Desktop now keeps its settings in `%LOCALAPPDATA%\Claude-Data\claude_<package id>\`;
  `%APPDATA%\Claude` and the `Packages\Claude_*\LocalCache\Roaming\Claude` copy are stale there, so
  entries written to them (and Cast) never showed up in Settings > Developer. The installer now
  writes the Claude-Data file first (backup of each file, other entries kept), logs which file
  Desktop reads, and still updates the older copies that exist. `-ListConfigFiles` prints the list.
  The Plan B connector switch and `repoint-connectors.ps1` default to the same file. Install guides
  (English and Danish), the installer README and the deployment notes name the right folder.
- **Plan B and repoint scripts leave a running Claude Desktop alone:** `connectors.ps1` and `repoint-connectors.ps1` now refuse to write the Desktop config while Claude Desktop runs (it rewrites the file when it quits and would undo the change); a dry run still works. The saved-values fallback of `connectors.ps1` only applies to `-To pi` without `-ConfigFile`. Script headers and test notes match the code.
- **Desktop guard lows:** the Claude Desktop check now loads the installer's process check only when it is needed (a dry run works without the installer file), refuses when that file has a parse error, and the repoint rollback message says to start Claude Desktop, not restart it. Tests now run the real process check under strict mode and cover both saved-values cases (desktop-guard-lows).
- **Module error log no longer files early errors under the previous world:** errors captured
  before the world is known stay in memory and are saved once the world is bound, so a world
  switch cannot leave them stored under the old world's marker (backlog `diagnostics-early-errors-world`).
- **Em dash sweep, mcp-server:** the remaining em dashes in `packages/mcp-server` (comments, test names and a few message strings) are rewritten as commas or colons; the em-dash baseline drops by 224. No behavior change.
- **The merge gate refuses while main is red:** `lane-merge` now refuses any merge when main's last
  completed push run of `ci.yml` failed, and names the run. The fix PR passes by carrying an
  `Unblocks main: <what it fixes>` line in its description.
- **Merge gate runs the shared unit tests:** the drift check now runs `npm test -w @gnuminator/shared`
  on the merged tree whenever `shared/` changed, so a shared change that breaks them is refused
  before merge. The gate also treats a cancelled CI check of a mixed run as blocking, and a matrix
  leg skipped by `if:` in a newer run clears an older cancelled shard check.
- **Merge gate and a superseded CI run:** `lane-merge.mjs` no longer refuses on a CANCELLED check from a run that a newer run of the same workflow replaced on the same head, and a job name that kept its unexpanded `${{ }}` expression (cancelled before it started) now shares a key with the expanded name of the newer run (Backlog `gate-superseded-cancel`).
- **Species no longer shows as "[Circular Reference]":** `get-character` and the other reads that
  sanitize a document now treat only an object's ancestors as a cycle, so the species item that
  appears both in `details.race` and in the item list keeps its data in both places. One call
  walks at most 50,000 objects (get-character-race-circular; PR #939).
- **Module link follow-ups:** a normal start no longer starts the heartbeat twice, a late link-up always marks the link connected, the first-connect warning says the bridge keeps dialling unless auto-reconnect is off, and stopping the bridge while it is still connecting no longer blocks the next start until Foundry reloads (Backlog `heartbeat-after-retry-lows`).
- **Module heartbeat after a late connect:** when the first connect to the AI Tool server fails and a background retry later succeeds, the module now starts its heartbeat and reports the link as connected. The first-connect warning no longer promises a retry for a settings error (Backlog `ready-heartbeat-after-retry`).
- **Main green again:** the lane skill is trimmed back under its word budget, which two merges had pushed to 1,927 words and turned main's CI red.
- **Actor picture tool, review follow-ups:** `plan-actor-image` is now marked as a write (it stores the picture file when you plan); a link or junction to a network share is refused without being followed; the Windows path rules are tested on every platform; the picture's size and path are checked again when the file is read; the module refuses on its own when the "Actor images" switch is off; an older module gets "update the module" instead of "switched off"; an actor whose name has no letters or digits gets the folder `actor-<id>`. A plan that is never applied still leaves its picture file in `assets/ai-art` (Foundry cannot delete files from a module) (Backlog `actor-image-lows`).
- **Module link:** a connect that was replaced no longer clears the cancel handle of the newer connect; tests cover stop then start in one tick and the single heartbeat start (Backlog `connect-cancel-lows`).
- **Characters and rules lows:** plan-pc-creation refuses a repeated item uuid, passes its warnings
  to the dashboard diff, and its description names the Character creation switch (listed in the EN
  and DA GM docs). A failed helper build is logged by error code or name only, the player slug is
  trimmed again after shortening, `player-preset` reminds you to delete the file after sending, and
  the login-refused text points to Download my helper.
- **Small tool and eval clean-ups:** asking for a tool module that is not in the module list now
  throws instead of building it silently (a module another one uses still builds on demand);
  `usage:calls` skips its connector hint when a custom log folder is set, refuses `--pi` with any
  `--dir`, and words the hint for one or several connectors; the tool eval no longer treats the
  Danish `nå` as Norwegian.
- **Merge gate relaunch supports nested module folders:** the copy of main's gate under `scripts/lane-merge/` keeps sub-folders, and the same-gate check lists them, so a nested module no longer makes every run relaunch. More gate tests: a vault that exists but cannot be read, and three cases where a skipped matrix leg must not clear a cancelled check (Backlog `lows-sweep-process-1114b`).
- **Co-GM dashboard lows sweep:** stale stylesheet paths in comments, single-user wording in
  `.env.example` and `auth.ts`, the `X-CoGM-Token` header in the naming rule, `autoApply` on the
  feature row type, a real type check on the features reply, and typed switch answers in the e2e
  specs.
- **Live window and dashboard:** the Live window's light theme beats the theme file load order and drops an unused block; the Live-views guide (English and Danish) says the window follows Foundry's light or dark setting. The studio pin check accepts `--stage=x` and `--base=x` and exits 2 on an unknown argument.
- **Live window colour scheme:** the live window now follows Foundry's own window rule: the windows scheme decides, the interface scheme is ignored, and a browser that reports both dark and light counts as dark.
- **Token ring script:** `apply-rings.js` saves the original art backup before changing the actor (and removes it if the update fails), and it only switches the fit mode when an actor was changed or reverted.
- **Pi lows sweep:** the container test image build gets 30 minutes instead of 10, the stdin refusal test feeds only the guard lines of the stage 32 scenarios to host bash, stage 28 UNDO lists the older kept driver copies, and the stage 9 header no longer shows a misleading `...` after a token script name.
- **Pi stage scripts, small review findings:** stages 6 (nightly backup tells a gone container from a silent Docker, restic summary kept in the journal), 24, 28, 30 (an interrupted run no longer leaves a service on old settings), 31 (folder list read once, device id checks, removal needs a known index) and 32 (a lost clock alert is retried, NTP warning), plus the game night watch (stop flushes its end post) and `require_quiet` (refuses at once on a silent Docker). Tests and container scenarios added (Backlog `lows-sweep-pi`).
- **Process lows:** the merge runner's supervisor posts one line when a child ends with a code other than 0, 1 or 3 or a signal, and a test covers `FOUNDRY_TEST_SERVER=GPU` picking the GPU lock.
- **Main red revert:** the draft revert PR lists the whole red streak and marks cancelled runs, a failed status poll no longer ends the wait, a hand-made rerun is waited for instead of repeated, and the changelog line uses the PR title. The script has tests with a fake gh and git.
- **Merge gate and runner judge main's newest commit, not an older run:** both now read main's tip and wait (runner) or refuse for a retry (gate) while that commit has no CI run yet, so a merge GitHub never started CI for is no longer read as "main green" from the run before it. A rerun of a cancelled run is no longer called a rerun after a failure, and "no completed run" and "not a list of runs" are retried by the runner like "cannot read" (Backlog `main-tip-run-check`).
- **Merge runner retries GitHub blips:** `gh pr merge` ending in `EOF` or `GraphQL: Something went wrong while executing your query` now counts as transient like a 5xx: the ready line stays and the gate runs again (up to three runs per head) instead of the PR being refused.
- **Narration voice environment is frozen:** `tools/narration/requirements-voice.lock.txt` pins the working voice venv (exact versions, cu128 torch); the README installs from it and a test keeps both in step.
- **One Opus pass, narrower list:** the merge gate, CI, green and the hooks (except the `guard-*` security hooks) now take a Sonnet review plus CI. `shared/src` counts as a wire contract only for the seven named contract files, and a test fails on a new `shared/src` file nobody classified. `npm run lane:risky` prints the Opus list.
- **Pi runner gate and Grave patch lows:** the gate logs a kept (vault) runner as "start queued", not "started", because the start is asynchronous; tests pin the stage read-back warning for a stopped vault runner and accept `--no-block` in the board-not-started checks. The Grave Domain patch comments name `world.player-items` and the domain spell grants, with tests for a non-Grave subclass, a subclass without spell grants, and an empty player-classes copy (Backlog `pr918-lows`, `grave-patch-lows-3`).
- **Player helper, found by running it end to end:** `find-book-entries` accepts the type "species" (dnd5e files species as "race", so the player skill's own wording found nothing). Every book passage a player tool returns has its GM secret blocks stripped. An unidentified item is listed, searched and opened under its unidentified name only (a placeholder when none is set). A wrong argument to a player tool now says which one, in a sentence, instead of showing a raw schema error. The player skill names the real entry types. The tool-sets page counts the 100 Claude Desktop tools apart from the five player tools.
- **Player connector lows from the first review:** a test now covers the 10 s cap on the initialize retry after a failed first start, the reference-name comment says it accepts single quotes too, and two lines of the player guide are re-wrapped.
- **Reference text and player guide lows:** `&Reference[...]` in book text reads the same whatever order its options come in (`apply=false condition=prone` reads "prone", `rule="Difficult Terrain"` loses its quotes). A player timeout message only matches a real "Query timeout:" error. The player guide's troubleshooting lines are re-wrapped and the double-click tip says Windows (English and Danish). Tests added for the capped player connector re-initialize and for the book warm-up (player-search-882-lows, player-wrapper-reinit-cap-test, player-guide-lows).
- **Player book search after a restart:** the first `search-books` after Foundry or the module restarts no longer times out. The module builds the player book indexes in the background at start (bridge user's browser), and the player read query now waits up to 50 s instead of 10 s for a cold build (player-search-cold-index).
- **Player tool messages and text:** a timeout reads "Foundry did not answer in time. Try again." instead of the bridge's query name. `&Reference[condition=prone]` reads "prone" and `&Reference[Spell Scroll]` reads "Spell Scroll", and a bare `@UUID[...]` reads "(link)" instead of vanishing, in book entries, on the character sheet, in GM rules search snippets and in creature biographies (one shared function; player-set-lows-4).
- **Player helper:** a character sheet shows an `@UUID` link in a feature or item description as its label (for example "Fireball") instead of the raw code. The player book tools no longer say "N results hidden" when a Strahd term filters a hit out, and a filtered entry answers "Entry not found", so nothing tells a player that a term matched. A failed player tool shows only the reason, without the "Query foundry-mcp-bridge.playerRead failed" prefixes.
- **Main green again after the ports check:** the port baseline now lists the one port literal each
  in `scripts/dev/usage-calls.mjs` and `scripts/test-env/small-obsidian-vault.mjs`, which merged
  before the check did. The proper fix (read those ports from `shared/ports.json`) is Backlog item
  `ports-baseline-two-scripts`.
- **Port guard:** the port-literal test no longer counts timeout options such as `timeout: 30000` as ports, and the Obsidian test-vault script reads its dashboard port from `shared/ports.json`; the baseline is lowered to match (Backlog `ports-baseline-two-scripts`).
- **Link state notice:** a link state write that finished after a newer one no longer logs a false "Could not share the link state" warning, and a "lost" sent while an "up" write is still in flight is written instead of skipped.
- **Voice log redaction:** `secret_key='...'` in single quotes is redacted too.
- **Pi compose docs:** the stage 24 header and `deploy/pi/README.md` list all seven names whose `$` or backslash values are refused.
- **Campaign copy start and refresh:** a start that times out waiting for the port now stops the shell it launched, and a failed restore of the previous copy reports both errors (pr888-lows).
- **Pi runner gate, follow-ups:** the gate now starts the board-keeping vault runner without waiting (`--no-block`), so a slow start can no longer delay stopping the board runner. Its journal line says "(kept)" instead of "idle" during play. Tests cover the vault runner in the unknown state and no longer pick up `GATE_KEEP_UNITS` from the environment. Stale "both runners" wording is fixed in the stage 17 script and PI-SETUP. Needs a stage 17 rerun on the Pi to take effect.
- **A failed first connect no longer fails the module's ready step:** when the AI Tool server does not answer in time at Foundry start (the daily restart, the Assistant GM joining while the backend comes up), the module logs a warning and keeps retrying in the background, instead of logging "Failed during ready: Connection timeout" and skipping the creature and player book index warm-ups.
- **Release approval limited to version tags:** the GitHub environment `release` now accepts only `v*` tags and no longer lets admins skip the approval. RELEASING.md says how to see the approval prompt without a real release (Backlog `release-env-tag-limit`).
- **Merge gate review carry, lows from PR 966:** the carry now also refuses when a note lists another patch after the carried review, pins the submodule diff flags, times out `git fetch` without asking for a login, fetches main once per run, and its tests cover mode-only and binary changes and clean up their temp repos (review-carry-over-lows).
- **Transcription always uses the model it says it uses:** `voice-stack.ps1 transcribe` now passes `--model large-v3` itself. The transcriber image bakes in its default at build time, and the image on the main PC was older than the large-v3 default, so the 2026-10-29 session ran on large-v3-turbo without anyone choosing it (review-quick-fixes).
- **Merge gate risky list:** tool modules, `tool-sets.ts`, `tool-budgets.ts` and `tools/player.ts` now count as wire contracts, and `tools/modules/guarded-changes.ts` as guarded writes, so a PR touching them needs an Opus review (Backlog `risky-list-tool-modules`).
- **Merge runner retries GitHub 5xx:** the merge runner now retries a merge that GitHub answered with a 5xx error (such as a 502 Bad
  Gateway from `gh pr merge`) instead of refusing the PR, so a short GitHub outage no longer needs
  a lane to write a new ready line. A PR whose head is already on main while GitHub still shows it
  open (the merge landed but GitHub lost the event) is marked done instead of gated again.
- **Multi-PR Backlog items stay open:** a PR body line `Backlog-part: <id>` makes the merge runner
  log "part PR #n landed on main" on the item instead of closing it; `Backlog: <id>` still closes
  it. A PR body the runner cannot read keeps the item open too (runner-multi-pr-items).
- **The merge runner restarts itself when its code changes:** at the start of each round it compares
  its own files with `aitool/main`. When they differ it fast-forwards the main checkout and runs
  itself again as a child; if the checkout cannot be updated it posts one #pr-log line and exits 3.
  A runner started before a merge no longer keeps running the old code (item
  `runner-restart-on-change`).
- **Scene mood focus after a scene change:** after the click that reloads the moods because the scene changed, the focus now moves to the first mood once the new list is on screen, instead of on a frame callback that could run before it (Backlog `scene-mood-focus-flake`).
- **Script messages and machine paths:** Plan B and backup scripts no longer name internal Waiting
  items in their errors, `start-bridge.cmd` uses the FAILED prefix with blank lines between messages,
  and the machine paths of Plan B, `pull-restic.ps1` and the module archive (Plan B root, test
  server, backup drive) now come from one file, `scripts/machine-paths.json`. The scheduled-task
  registrars and the other pull scripts still carry the drive letter (script-output-tidy).
- **Fewer shared-type copies:** the two private `SceneInfo` helpers in the module and the two
  `WorldInfo` view types in the dashboard are renamed to what they are, so they leave the
  shared-type copies list (no behaviour change).
- **One `escapeHtml` and `sleep` in shared:** the MCP server's Tarokka text and guarded-write polling use the shared helpers instead of private copies (Backlog `shared-util-dedupe`).
- **Pi SSH log, exact token commands only:** stage 9's wrapper now treats only the exact `set-dashboard-access.sh` and runner-token commands (vault and board) as secret-carrying; anything else, including a token command with `;`, `&`, `|`, a backtick, `$(` or a newline added, keeps its full text in the log. The debug-level warning in the MCP server now names the actual log level. Not yet deployed to the Pi (needs the user's OK and a dietpi-backup).
- **Test and CI review lows:** the vault-canary test waits for three equal reads before it checks the folders, the stream-state spec says what its second test covers, the studio pin check has a five minute download cap (and the CI job ten minutes), exits 2 for a missing `--stage` file or a flag without a value, the CI path filter keeps the diff in a variable, PI-SETUP names `npm run studio:pin-check`, and the Actor Studio comparison takes the effect share only when a source exists (Backlog: pr896-lows, pr885-lows).
- **Tool eval review lows:** a crashed or timed-out run now fails its gates instead of passing
  the no-write gate, every `ANTHROPIC_` and `CLAUDE_CODE_USE_` environment key is removed before
  `claude` starts, a missing `claude` binary exits with code 2, the Norwegian check works around
  `nå` and `også`, the four prep write tools count as writes, and the "Play is off" check needs
  Play next to the connector or switch wording.
- **Toast story shots show the toasts:** the `components-toasts--*` Storybook baselines now capture the toast stack, not only the "Show the toasts again" button. Toasts stay up in Storybook, and the shot clip includes them.
- **The wiki deploys again:** the Wiki workflow failed on every merge to main since 2026-11-12 because the Pages upload action calls another action by tag, which the repository's pinning rule refuses. Its steps are now written out in `wiki.yml` with pinned actions, and a test bans that action.

### Process and tooling

- **Release PRs and the player extension:** the merge gate's release-PR check now knows the two player extension files that `version:sync` stamps (`tools/player-connector/manifest.json` and the `VERSION` line in `server/index.js`), so a release PR that only bumps versions passes it again. Backlog `release-v0-29-0`.
- **One script writes the Backlog:** `node scripts/backlog.mjs` has `status`, `claim`, `progress`,
  `release`, `done`, `add` and `low`. Each write pulls the vault, edits one item, checks that
  nothing else moved, commits only its own files and pushes, and redoes the edit on a rejected push
  (up to 5 times). A new hook, `guard-backlog.mjs`, refuses hand edits of `Backlog.md` from lane
  worktrees, and the lane and planner skills point at the script with lower word budgets that a
  test now checks (item backlog-tool).
- **Planner messages to lanes:** the planner may message a lane that has been idle under 55
  minutes; past that (above about 100k context) it starts a fresh session with a brief (the user,
  2026-11-12).

### Orange Pi

- **The nightly backup forgets the right snapshot:** when the foundry container came back during the copy, the night now forgets the snapshot that run made (its id comes from the summary of `restic backup --json`), not whatever `restic snapshots --latest 1` listed first, which could be an older snapshot of another path set. A Docker daemon that does not answer at the check after the copy now fails the night and keeps the snapshot, with a line saying not to restore it before it is looked at. Run stage 6 again on the Pi to deploy it (Backlog `backup-torn-snapshot-id`).
- **One test image and one test library for the Pi container tests:** the 21 scenario scripts in
  `scripts/pi/container-test/` no longer install their packages at the start of every run. They run in one
  prebuilt ARM64 image (`container-test/Dockerfile`, published by `pi-images.yml`, built locally when it cannot be
  pulled) and share `container-test/lib.sh` for `pass`, `fail`, the counter and the "only in the test container"
  guard. The tests call one helper, `runStageContainer`, instead of 19 copies of the `docker run` line, and a new
  test fails when a scenario script does not source `lib.sh` or brings its own `pass()` or `apt-get`. Tests only:
  nothing changes on the Pi.
- **Cutover guards tightened:** the Docker cutover now refuses while a dnd5e system trial or a kit session is open. A missing or failing `pgrep` no longer reads as "no container process" in the rollback, the stack guard and the nightly backup (they refuse instead). The nightly backup fails the night when Foundry's container came back during the copy (`restart: always` after a Docker restart), and `require_quiet` counts players when Foundry answers although the Docker daemon is silent. Tests cover the Docker start failure, the `docker_off` pass-through and the new refusals (backlog `cutover-lows-967`).
- **Grave Domain patch check and docs tidied:** the patch check now compares text the way the baseline does (`<hr />` and `<hr>` are the same) and counts the Use activity's spend targets; its failure message says the file is uploaded but the patch is not applied. Stage 22's header and the Pi setup guide say that `MODE=check` includes the grave check and that the snapshot is the only way back. The combined check file is tested with the real grave source, and the container scenarios cover `MODE=check` with the patch and `grave-check` without the file. The Pi setup guide's Actor Studio paragraph now reads as one chain from `aitool.8` to `aitool.11` and names the cosmetics from the fork's PR 4; the fork's `FORK-SYNC.md` records that the fork runs no release workflow and how `module.zip` is built by hand.
- **The PM board keeps rebuilding during play:** the stage 17 runner gate no longer holds the vault runner while a session is marked or a player is connected; only the board repo runner is held. Tests cover both runners with players connected (`gate-board-runner-on`).
- **Stage checks wait for a joining GM browser:** the "players are online" check re-reads Foundry's user count for about 10 seconds (longer when Docker does not answer) when the only excess could be a GM browser that is running but has not logged "joined world" yet. A real player beyond the GM browsers still refuses on the first reading (Backlog `grave-check-wrong-pack`).
- **Grave Domain content patch:** a new GM script, `grave-domain-patch.js` (stage 22 `MODE=grave-patch` and `MODE=grave-check`), makes Circle of Mortality grant Spare the Dying (Wisdom, always prepared, 30 ft and a bonus action on the granted copy) and gives Channel Divinity: Path to the Grave a Use activity that spends one Channel Divinity use. Run on the test server; the Pi part is prepared and waits for a Pi sitting (grave-domain-content-patch).
- **Grave Domain spells always prepared:** the Grave Domain content patch (`MODE=grave-patch`) now also sets the five Domain Spells grants on the subclass to always prepared (they came from the D&D Beyond import as not prepared, so a cleric rebuilt through Actor Studio got the domain spells unprepared). `MODE=grave-check` looks at the player copies too, and now reads the two class features in `world.player-items` where the baseline puts them (it looked in `world.player-classes`, so it could not pass on a real world). Existing characters keep what they have; the Pi gets it in a later sitting (Backlog `grave-domain-prepared-patch`).
- **Grave patch test lows:** the check error says "run the baseline" when only the player copies are behind, the Use activity check is one helper for the module pack and the player copy, and new tests cover the `<hr />` form and the player-copy message (Backlog `grave-patch-lows-2`).
- **Fewer secrets in logs:** at `LOG_LEVEL=debug` the backend now cuts each query payload to 500 characters and prints a warning at startup that the log may hold chat and GM notes. The Pi's SSH log (stage 9) logs the exact commands of the token scripts (Discord token, tunnel, dashboard access, runner token file) by kind without their text; every other command keeps its text. The Discord bot prints an error's message instead of dumping the object. Takes effect on the Pi at the next stage 9 and bot deploy (Backlog: log-hygiene).
- **The Docker cutover can run:** stage 24 `MODE=cutover` is no longer refused. Once the stack runs as containers, every stage
  that would start, restart or enable Foundry, the bridge, the dashboard or the Assistant GM stops at once ("the stack runs
  as containers") before it changes anything, also with `FORCE=1`, also for a stopped container, and also when the Docker
  daemon does not answer. A test fails for a new stage that starts a unit without the guard. The Discord bot stays a unit and
  its stages are not guarded.
- **The nightly backup knows the containers:** it stops and starts the Foundry container, checks that it is stopped before
  restic copies the worlds, leaves the Assistant GM out of the player count, and reports an error when the Docker daemon is
  silent and `foundry.service` is not running. Run stage 6 again before the cutover to get the new script: `MODE=cutover` refuses, dry run
  too, while the installed script does not know the containers.
- **Cutover and rollback are written down as two sittings** (a rehearsal on other ports, then the switch with a dry run first)
  in `deploy/pi/README.md` and `docs/dev/PI-SETUP.md`. Nothing was run on the Pi; the new tests run stand-ins in an ARM64
  container (Backlog `pi-compose-cutover`).
- **Crash-loop guard and clock check (stage 32):** the bridge, the dashboard, Foundry and the Assistant GM browser now stop after a burst of failed starts and say so in #gm-bot (OnFailure drop-ins; nothing is restarted by the stage), Foundry restarts after a clean exit too, and a 15 minute timer posts when the Pi's clock stops being synchronized with NTP. Not run on the Pi yet; it needs a snapshot and the user's OK.
- **Stage 26 UNDO reads the saved file by grep's exit status:** a saved copy grep cannot read now stops the undo before any key changes (the earlier readability test did nothing when the stage ran as root). Stage 25's "run did not finish" message says "the old folders are back" only when the folders really were put back.
- **Plan B restore: the app folder swap says where every folder is:** `restore.ps1` retries the move of the old app folder too, and a failure names the case (no app folder before, something sitting in its place, the old one moved back or left in its `-<build>` folder). A test now makes the rename fail.
- **Stage 13 container test:** a new scenario upgrades from an installed `aitool.9`. The Pi setup guide and the changelog now say `aitool.10` also carries the `aitool.8` review fixes, and that `aitool.8` never reached the Pi.
- **Stage 28 read-back proves the watchdog is armed:** the Assistant GM driver logs `page watchdog armed` when its page watch starts, and stage 28 counts the restart as a pass only when the same run of the unit logged it (a join with `GM_PAGE_WATCH=0` now rolls back). The stage also refuses a driver without the new `page-armed-log` feature word. A failed put-back of the old driver stops with the file to copy by hand instead of passing silently. `UNDO=1` changes and restarts nothing when the newest `.prev-*` is the deployed driver already, and words its result from the driver's own feature line. New container scenarios cover a stale journal, a join without the armed line, a second `UNDO` and an older build with the page watchdog (Backlog `pr843-lows`).
- **Docs:** the Pi setup guide says the page watchdog has the link check's cap of three restarts in six hours but its own count (up to six under compose), lists the preconditions of the real-Chromium freeze check and the `systemctl restart` recovery that needs the user's OK, says stage 28 refuses a missing or disabled unit and that the stopped-unit line is not a pass, and states that the container scenarios run Debian's Node 20, not Node 24.
- **Review lows of the stage 26 and Plan B work:** the CHANGELOG line for v0.28.0 about stage 26 UNDO is back to what that release shipped; a stage 26 scenario makes grep fail on the saved copy and checks that UNDO stops with nothing changed; a stage 25 scenario checks both "run did not finish" messages; the Plan B app swap test checks where the folders really are; the unpack comment in `lib.ps1` sits above its function again (Backlog `pr889-lows`).
- **Pi sitting list in the Backlog status:** `node scripts/backlog.mjs status` now prints how many runs wait on `Pi sitting list.md` and names open items whose newest progress line says merged for more than 3 days, so a merged item with only a Pi run left moves to the list instead of staying in the Backlog.
- **Stage 30 (player connector) is stricter and safer to rerun:** a failed check at the end of a real run (the 401, the 421, the ports, the bridge control port) now makes the run exit 1 instead of only warning. The "players online or recording" refusal comes before the first write, not after. `DASHBOARD_ALLOWED_HOSTS` missing from `dashboard-access.env` stops the stage instead of writing a list with only the player host. `UNDO=1` restarts a service only when its own input changed, and takes out the exact host (dots are not wildcards). A container scenario now runs the stage against a fake systemd.
- **`control_port_check` ignores the Pi's own tailnet address:** a listener on 31414 bound to the Pi's own tailscale interface (ss prints the address with a `%tailscale0` scope) no longer gives a false "returned 2" in stages 12, 24 and 30.
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.8`:** `13-player-creation.sh` installs the fork release `2.10.5-aitool.8` (checked against its `module.zip` sha256), which sends Take Average as a real change event. `aitool.8` never reached the Pi: its zip was packed with backslash paths, so it was replaced by `aitool.9`.
- **Cloudflare setup script for the player connector:** `--out` refuses an existing file and any folder under a `.git` (a checkout, a worktree, the vault) before it makes a token, creates the file with `wx`, and does not claim "mode 600" on Windows. `--host` must be a name inside `--zone`. The hook asks for the user's OK on `player-connector-cloudflare.mjs --apply`. The token list in the script header and the sitting note names Account Settings: Read and Zone: Read.
- **Stage 31, who the GM vault is shared with:** `31-gm-vault-peers.sh` adds a PC to the GM vault and takes one off without
  touching a vault file or any other setting (a report, `ADD=1`, `REMOVE=1`; remove refuses until another PC holds the whole
  vault). Used to move the vault to the GM's own PC (D-139).
- **Player connector: email sign-in on the Pi:** stage 30 merges the remote part (`appAudience`, `emailPlayers`, `remoteEndpoint`) into the installed player table without touching the service-token players, allows `player-remote.spennerit.com` in `DASHBOARD_ALLOWED_HOSTS`, checks the table (counts only, never an email) and the 401 on the remote host. `player-connector-cloudflare.mjs --remote` reads the Access application's AUD tag and sends only that part (backlog `remote-player-connector-pi`).
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.10`:** a player's Equipment tab picks (holy focus, tools, weapons) and the gold roll now survive a trip to the Class tab and back; before, the Class tab wiped them on every visit. The build also carries the review fixes from `aitool.8` (one native event for Take Average, a tidier spell ability carry-over, a leftover debug log removed). The stage's downgrade-guard tests now use `aitool.11` as the "newer installed build".
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.11`:** the spell ability starts on the class's own ability (Wisdom for a Cleric), a class's starting armor and shield come out equipped after Confirm, and the Equipment tab shows a hint (and the window warns on close) until the gold-tile choices are clicked. The stage's downgrade-guard tests now use `aitool.12` as the "newer installed build".
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.12`:** the species, subclass, feat and spell pickers hide a 2014 entry when a 2024 version of it is offered, so players see one Forest Gnome, one Magic Initiate and one Aberrant Sorcery instead of both. 2014 entries with no 2024 version (Grave Domain, most Monsters of the Multiverse species) stay. The stage's downgrade-guard tests now use `aitool.13` as the "newer installed build".
- **Stage 13 pinned to Actor Studio `2.10.5-aitool.9`:** the same build as `aitool.8`, repacked with forward-slash paths. The `aitool.8` `module.zip` was packed on Windows with backslash paths, which the stage's zip check refuses (found on the first Pi run; nothing was installed).
- **Game-night watch follow-ups:** the PC watch takes `--env-files` (one or more files, comma separated); the old `--env-file` still works but warns, because Node itself reads that flag. On the Pi watch a quiet night (no event for 2 hours) now silences a failing bridge link as well as a failing Foundry, and PI-SETUP names the window left (a last event between 02:30 and 04:30). A stop signal during a round no longer posts "the service is stopping" twice. Stage 29 also restarts the watch when the bot env file is newer than it, a stage 26 rerun repairs a watch a cut-off run left on old settings, and stage 26 and `set-discord-token.ps1` wait for the watch's "watching" line through one shared helper. A new container scenario covers a unit that stops first, and a comment about what the journal holds is corrected. Needs a stage 26 and 29 rerun on the Pi to take effect (Backlog `pc-watch-env-file-flag`, `watch-lows-863`).

### Discord bot

- **Bilingual bot posts:** everything the bot writes for people is now Danish first with English
  below: the recording notice, the `/record` replies, the "session is over" post, recorder alerts in
  the GM channel and the owner's storage and backup DMs. `/record` has Danish descriptions for Danish
  Discord clients. Game terms stay English in the Danish text. Logs stay English (Backlog
  `bot-language`).

### Module

- **The bridge link has its own file:** starting and stopping the link, its connection state, the
  heartbeat, the "server not found" notice and the GM link toasts moved from `main.ts` into
  `bridge-link-lifecycle.ts` with their own tests; `main.ts` hands over to it, and a test keeps
  link state from growing back into `main.ts`. No change in how the link behaves or its timings
  (Fable review pick R9).
- **Em-dash sweep, foundry-module:** about 460 em dashes in code comments and test titles rewritten
  as commas or colons; no behavior change. Messages the tool returns at runtime are unchanged.
- **Bloodied token rings:** a token whose actor is bloodied shows a red dynamic ring, on the TV and on phones. dnd5e's own damage flash and defeated ring are unchanged (I-093).
- **Live window follows Foundry's light or dark setting:** the live strip in the Foundry window now
  shows a light look when Foundry is set to light (the window's colour scheme, else the interface's,
  else the browser's), and changes at once when the setting changes. Dark stays the look it had.
- **Casting a spell with a pact slot:** a multiclass warlock's pact slot now counts for a spell cast with a normal slot when it is the lowest slot that fits. `spellLevel` must be a whole number from 1 to 9 and may not be lower than the spell's own level (the item is not used). With an attack form (`rollAttack`), with no dialog (no-canvas browser) or with one usable activity, only that activity's "consume spell slot" box counts; with a dialog and several activities, a spell with any no-slot activity is left to dnd5e. The no-canvas message names the level when a slot was switched.
- **Character creation:** a class that sits inside a container no longer becomes the character's original class.
- **Live window:** it follows Foundry's light or dark change through the `core.uiConfig` setting hook (also when only the interface theme changes) instead of the settings-window close hook.
- **Error buffer:** a world without an id now logs a warning instead of silently not saving the buffer.
- **One definition per wire type:** the module now takes `GuardedOp`, `ChangeRecord`, `ModuleHelloData`, `SceneInfo` and `WorldInfo` from `@gnuminator/shared` (type-only) instead of keeping copies. A lint rule allows only `import type` from the shared package in module source, and a ratchet test stops new copies of shared type names (Backlog `shared-type-imports`).
- **The Veil explained:** the Join page look setting and its dialog now say The Veil is the campaign look (castle in the mist, lamplit line) and how to undo it; the Dice So Nice theme is named "AI Tool: The Veil (campaign look)" (backlog item veil-explained).

### Tests

- **Campaign copy refresh keeps the old copy if the swap fails:** if the final move of the new data folder fails, `campaign-copy.ps1 refresh` moves `data.prev` back so the copy is never left empty. Also: the start and pid checks use the data folder of the `-Root` you pass (not a hardcoded name), `start` stops the shell it launched when it cannot find Foundry's process, and the docs note the tar space need, the "file changed as we read it" retry and that `admin.txt` is copied only when server A has one.
- **Dashboard browser tests in their own CI job:** the Playwright tests now run in three parallel shards, only on a pull request that touches the dashboard, shared, the lockfile or the workflow (always on main), under one summary check `dashboard-e2e (browser tests)`. A test pins the path filter and that the specs import only from the dashboard and shared (pick R2).
- **CI runs checks in groups:** the build-test job calls eight groups, and the ARM job one, with `node scripts/checks.mjs --run <group>` instead of about eighty steps. A group runs every check in it, names each red one, and writes a table of checks and seconds to the job summary. The Pi container matrix is generated from `scripts/checks.mjs` too. Adding a test is one line in `scripts/checks.mjs`; a test fails if `ci.yml` holds a test command outside such a call. The three required check names are unchanged.
- **CI runs the Pi container tests in parallel, and only when a Pi file changed:** the 17 container tests are now a `pi-container` matrix job behind a `pi-changes` path filter (`scripts/pi/`, `scripts/plan-b/`, `scripts/gamenight-watch*`, `deploy/`, the lockfile, `ci.yml`). A pull request that touches only the dashboard skips them; main and manual runs always run them. The required check `build-test (ARM, Node 24)` keeps its name and is now a summary that is red when the ARM steps or a shard fail. `build-test` and `build-test-arm` get 25-minute timeouts, the matrix 20. A new test (`scripts/pi/ci-pi-filter.test.mjs`) fails when a path a container test mounts or reads falls outside the filter (Backlog `ci-pi-matrix`).
- **ESLint now lints plain JavaScript:** the untyped recommended rules run on the tracked `.js`, `.mjs` and `.cjs`
  files, `.claude/hooks` included, and the findings are fixed. A test fails if ESLint ignores a tracked plain JS file
  that is not on the named skip list in `eslint.config.mjs`.
- **Small repairs to earlier guards:** `green --quick` now runs the line-count ratchet when a counted source file changed, and `--except` on a file at or under the limit refuses instead of dropping its entry. A test fails when a file under `scripts/lane-merge/` lacks `// @ts-check`, when a Pi container scenario script is in neither the CI matrix nor the named list of those that run elsewhere, and when the e2e shard command drifts from the `e2e` check. The e2e and visual shard lists come from `node scripts/checks.mjs --matrix e2e|visual`. The reviewer notes now describe tool modules instead of "one set in `tool-sets.ts`", and the command hook says why `TEST_ALLOW_CUTOVER` stays on its ask list (Backlog `followup-stick-repairs`).
- **GitHub merge queue for main:** CI also runs on `merge_group`, so queued PRs are tested together on
  top of each other in parallel. The merge gate enqueues a PR (instead of merging it) when main's
  ruleset has a merge queue, and merges as before when it has none. The merge runner no longer waits
  for main's CI between PRs when a queue is on, follows each queued PR to merged (or takes it off the
  merge train when it leaves the queue), and reruns a check that sits in progress for over 20 minutes
  while its run is completed (item github-merge-queue).
- **Line ratchet on main:** a temporary exception lets `scripts/lane-merge.mjs` stay at 2,175 lines after two merges crossed (#959 and #961); the follow-up moves code out of it (Backlog `lane-merge-split`).
- **Line-count ratchet:** `npm run line:ratchet` fails when a source file over 1,000 lines grows or a new file crosses
  the limit. The baseline is `scripts/line-baseline.json`; `--update` only lowers it and `--except <file> "<reason>"`
  records a named exception. CI and `green` run it.
- **Weekly pace:** a measured profile now runs through `paceFor`, `usage:week --json` and `usage:now`; the idle-weekend test asserts the weekend share; `usage:now` takes the week start from one helper, `weekStartFor`; the usage log zone assumption is commented (Backlog `pace-lows`).
- **CI lows sweep:** the main-red auto-revert reads the run state with retries and strips only a trailing PR number from a commit title, the unused-code ratchet fails when knip's report or the baseline changes shape, and the workflow pin test bans composite actions by name without regard to case.
- **CI lows sweep, round 2:** a test checks that each place named in the Pi scenarios list (workflow, runner file, check) exists, the merge train reset has a test for a merged PR without its merge commit, and comments on CI order, the coverage check and the lock test now say what is true.
- **Test lows sweep:** the page-shot guard test no longer throws when `__screenshots__` is missing, the ports test pins a timeout beside a real port and `timeoutMs`, `gamenight-watch --env-files ''` falls back to the default env file, and the mutation ratchet's count-drift message says how to reset the count. Stale comments fixed.
- **A red main reacts by itself:** when a CI run on main fails, a new workflow reruns the failed jobs once; if the rerun fails too it opens a draft PR that reverts the merge that turned main red. The PR is never merged automatically (Backlog: main-red-auto-revert).
- **No more fixed sleeps in the dashboard and Discord bot tests:** the unit tests wait for a condition (or age files with utimes), and the browser tests use the page clock for timers and a settle step for "nothing happened" checks (Backlog `more-fixed-sleeps`).
- **Safety-core mutation survivors killed:** eight new tests cover the six top survivors of the 2026-11-11 mutation run on guarded writes: the feature switch of the asked feature, the redo refusal when a change left the history, the delete conflict check, the Foundry rollback after a failed vault write, the rollback order after a partial apply, and the vault re-check inside the file lock (Backlog `mutation-core-ratchet`).
- **Weekly mutation ratchet for the safety core:** `npm run mutation:core` runs Stryker (Vitest runner, shared read from source, `ignoreStatic`) over the guarded-write code and fails when the score drops below `scripts/mutation-baseline.json` (77.87% from the first run). `--update` only raises the floor. It runs weekly in `.github/workflows/mutation-core.yml`, not in `ci.yml`.
- **One table for ports:** the live, test and rehearsal ports are in `shared/src/ports.ts`, with
  `shared/ports.json` for scripts. The bridge, dashboard and standalone defaults read from it, the
  voice stack and LiveKit scripts take their forbidden-port list from it (their READMEs now list
  the test server B and C ports too), and a test fails on a new port literal in production code.
  Plan B's and the Pi drill's own lists are still separate copies, checked against `servers.json`.
- **Real tool usage in the weekly check:** `npm run usage:week` now ends with a line on the MCP tool
  call log (calls, tools used of the catalog, never used, error rate, tools with most errors) and
  `--write-vault` adds the same numbers to the weekly note. `npm run usage:calls` gets `--line`
  for that one line and `--pi` to read the Pi's `_usage` folder over ssh, read-only (I-113).
- **Guarded-write tests use the shared logger stub:** the three test files in `guarded-write/` build
  their logger with `makeLogger()` instead of their own copy, lowering the harness ratchet baseline by
  three (server-harness-folders).
- **Obsidian tests use the shared logger stub:** the five test files in `obsidian/` build their logger
  with `makeLogger()` instead of their own copy, and the harness ratchet baseline drops from 69 to 64
  logger stubs (server-harness-folders).
- **One test harness, first folder moved:** the server tool tests' logger stub now lives in one place (`test-support/stub-tool-deps.ts`), and the scene-restore tests use the shared `makeTools` from `test-support/make-tool-harness.ts` instead of their own copy. The ratchet baseline drops to 69 logger stubs and 28 `makeTools` copies (server-harness-migration).
- **One tool test harness:** `packages/mcp-server/src/test-support/make-tool-harness.ts` holds the shared logger stub and `makeTools` factory for server tool tests. A ratchet test counts test files that still carry their own copy (70 logger stubs, 29 `makeTools`) and fails if either number rises. The `tools/dnd5e` tests use the harness.
- **Typecheck and tests read `shared` from source:** `@gnuminator/shared` has `exports` with a `development`
  condition that points at `shared/src`; typecheck passes `--customConditions development` and every
  Vitest config sets `ssr.resolve.conditions`. A fresh worktree typechecks and tests after `npm ci`
  without building `shared`. Release builds are unchanged (byte-identical output). `green --quick` fails
  with "run npm ci in this worktree" when `@gnuminator/shared` resolves outside the checkout.
- **The usage catalogue is generated, not committed:** `shared/src/usage-catalog.generated.ts` is
  gitignored and written by `npm ci` and the shared build, typecheck and test scripts; the Docker
  builds copy the module sources for that scan. `usage:catalog:check` now checks that the sources
  produce a valid catalogue.
- The Foundry module lists `@gnuminator/shared` as a dev dependency; the unused `@shared/*`,
  `@foundry-module/*` and `@mcp-server/*` path aliases are gone.
- **Port ratchet and the scripts' port lists:** the port-literal ratchet ignores durations (only a timer's delay argument, named timeouts and sleeps) and also scans `.py`, `.yml`, `.env.example`, `.bat` and `.cmd`. The forbidden list adds the rehearsal row and the Control Center port. Plan B's reserved ports and the Pi drill's refused ports now read `shared/ports.json`, and test-env-safety evaluates the `ports.json` path chain of the voice-stack, livekit and drill scripts under pwsh.
- **Mock weapon activities:** a mock weapon item has `system.activities` as an object keyed by id, so the captured-shapes pin runs instead of being skipped.
- **visual-baselines start check:** the script uses the same entry check as the other scripts (real paths, mismatch exits 1).
- **Unused code can no longer grow:** knip counts unused files, exports and types per package
  (`knip.json`, `scripts/unused-baseline.json`); CI fails when a count goes up
  (`npm run unused:ratchet`, `-- --update` lowers it). `docs/dev/ARCHITECTURE.md` now says the older
  permission layer guards actor creation and journals only.
- **Newest module versions rehearsed on the PC:** 3ds-atlas 1.6.0, autoanimations 8.0.6, automated-conditions-5e 14.610.4, calendaria 1.4.9, combat-tracker-dock 5.0.5, dae 14.0.22, dice-so-nice 6.4.5, healthEstimate 36.2.1, racooze-map-library 1.2.50 and travel-pace 5.4.0 pass `live:roundtrip` and `live:sweep` on test server A; ddb-importer 7.6.2 is held back because it drops its loot icons (404 on `storage/ddb/loot/tool.jpg`). Storybook goes from 10.6.1 to 10.6.5 (D-128, `update-newest`).
- **Dashboard page shots are no longer committed:** the 54 full-page screenshots (dashboard moments, drawers, player pages) are still rendered on every CI run, but uploaded as the artifacts `dashboard-page-shots-N` (one per shard that ran page tests) instead of compared with committed PNGs, so a PR that adds a control to a page no longer regenerates baselines. The 362 story shots are unchanged, and a test fails if a page PNG returns to `__screenshots__`.
- **Vitest 5:** every workspace and the LiveKit recorder run on Vitest 5.1.0 (pinned), with one Vite
  and one esbuild range across the repository, one `vitest.shared.mts` that every Vitest config
  extends, and a `deps:check` guard that fails when a shared dependency uses different ranges.

### Obsidian

- **Long Changes months open the right part:** the dashboard's 📓 link on a change now opens the
  `-p2`, `-p3` note that holds it (`list-recent-changes` adds a `notePart` per change). Each Changes
  note has a `part` property and the Changes base sorts a split month by it. Tests cover a session
  note linking to a `-p2` note and an export of more than 400 changes pruning a part that is gone
  (PR 911 review lows).
- **A busy month no longer makes one giant change-log note:** the monthly `AI Tool/Changes/<month>.md` note now holds at most 400 changes and rolls over to `<month>-p2.md`, `-p3` and so on (oldest changes stay in the first note, so a full note never changes); one change shows at most 40 diff lines. A 2.9 MB note with 6,864 changes had made Obsidian run out of memory and show a grey screen when it opened the test vault. Session notes link to the right part (Backlog `obsidian-test-vault-fix`).
- **Small test vault for the plugin:** `node scripts/test-env/small-obsidian-vault.mjs` builds a throwaway vault with the plugin and a made-up Library, for checking the graph commands by hand.

### Tooling

- **Gate scripts are typechecked:** `checks.mjs`, `green.mjs`, `lane-merge.mjs` and `drift-check.mjs` now carry `// @ts-check` and are checked by `npm run typecheck` (so in green and CI) through `scripts/tsconfig.json`. Types and JSDoc only, no behaviour change.
- **The lane skill's gate recipe is pinned by a test:** the dry-run recipe must extract `scripts/lane-merge.mjs` and `scripts/lane-merge/` from main together; a test fails if it goes back to copying only the entry file.
- **Releases wait for an approval, and workflow actions are pinned:** the publish job of `release.yml` runs in the
  GitHub environment `release`, so pushing a tag builds but only publishes after the user presses Approve in the
  Actions run. Every `uses:` in `.github/workflows` is pinned to a full commit with the version as a comment, and
  `scripts/workflow-pins.test.mjs` fails on an unpinned action or a publish job without the environment
  (github-hardening).
- **GPU lock:** `lock.ps1 -Server GPU` is a lock for the RTX 5080 (take, queue, release, `take -Force` for a crashed holder), so lanes run one GPU job at a time. It shows on the board as `server-gpu` on the `Test servers.md` note.
- **The merge gate is split by gate:** `scripts/lane-merge.mjs` stays the entry point and keeps every export, and the code now lives in `scripts/lane-merge/` (risky list, review notes, CI checks, changelog check, merge train, announce, relaunch from main, drift run and the main run). No behaviour change. Main's copy of the gate is now fetched as the entry file plus that folder (relaunch, merge runner and the lane skill command), and a test keeps the entry file under 110 lines. The temporary line-ratchet exception for the gate is gone.
- **Live check line in the merge gate:** a PR that touches the Module source or the Pi stage
  scripts is refused unless its description has a `Live check:` line naming the live run (or why
  there was none). The PR template carries the line.
- **Weekly pace by active hours:** `npm run usage:now` now writes `pace-expected-percent`, `pace-delta`, `pace-projected-percent`, `pace-active-hours-left` and `pace-profile-weeks` from an hourly weekday and weekend profile built from the usage log (Copenhagen time, smoothed, with a fallback table for a short log). `usage:week --json` carries the profile and the pace, and the planner skill judges the week by it instead of a flat 14% a day (Backlog `pace-active-hours`).
- **Planner state on one screen:** `node scripts/backlog.mjs status --planner` adds the open PRs with CI state and the review verdict for the head, the merge train count, main's CI, the due Waiting items, and a line for every accepted item nobody claimed for more than 3 days (Backlog `planner-state`).
- **Review lows from PRs 810, 817 and 820:** the shape capture script skips `flags` at any depth, folds every 16-character key into an id except a short list of real field names, and names kinds with fewer than three samples. The Foundry mock's documents now carry `_id` next to `id`, as real document data does, and the captured Combat and Combatant shapes are added. `UPDATE_FIXTURES` writes the change-list fixture in prettier's layout. The wrapper log roll no longer replaces a log another Desktop connector has just rolled (a unit test covers it). The ARCHITECTURE control-method list is in one place, and the foundry-ai-tool skill names the bridge's default log file.
- **One copy of small helpers (co-GM dashboard server):** `isRecord`, `asRecord`, `sleep` and
  `errorMessage` now come from the shared package in the dashboard's server code instead of
  private copies. No behavior change, except that a non-Error value in a log line is now written
  as JSON instead of `[object Object]`.
- **One copy of small helpers (mcp-server):** `isRecord`, `asRecord` and `sleep` now live once in
  the shared package, and the Obsidian and vault code uses them instead of private copies. No
  behavior change.
- `npm run tool-eval` runs 22 tool-picking cases through `claude -p` on the subscription (no API key) against a stub that serves the real tool list, and scores hard gates (no write without a yes, no stand-in when a connector is off, Danish replies) and good paths per model.
- **Tool modules (R9):** each tool family now has a small module in
  `packages/mcp-server/src/tools/modules/` that says how to build it, which tool definitions it
  lists and which calls it answers, and `tools/index.ts` lists every module once. The backend, the
  call router, the tool list and the test stub are built from that list, so a new tool family is
  one module file and one line in the index instead of edits in several places. Nothing Claude or the
  dashboard sees changes: tool names, schemas, descriptions, order and sets are byte-identical.
- **Tool sets and hints live in the tool modules (R10):** each tool's set, title and read/write
  kind is now written once, in the `tools` map of its module in
  `packages/mcp-server/src/tools/modules/`. `tool-sets.ts` and `tool-hints.ts` derive their lists
  from the modules, the size budgets moved to a user-owned `tool-budgets.ts`, and the tests no
  longer hard-code the number of tools. A new tool is now one place, not four. What each
  connector serves is byte-identical; the lists in `docs/reference/TOOL-SETS.md` follow the tool
  list order, and the build id changed once because of that.

### Discord bot and voice

- **Danish session notes in three layers:** `session-notes run --layers` also writes `raw.da.md` (the recogniser's text as it came, unsure words marked), `depth.da.md` (detailed GM notes per scene, linked to transcript lines) and `index.da.md`, next to the existing summary. The in-depth layer is one more Claude call per scene on the subscription, cached per scene so a usage limit only pauses (I-066).

### Build

- **New characters keep their species, background and class:** a character made with `plan-pc-creation` now has its species, background, original class and spellcasting ability set on the sheet. Before, the items were on the character but the sheet showed none of them (Backlog `pc-creation-links-check`).
- **Create a player character:** the new `plan-pc-creation` tool (Build set) plans a character actor with a name, an owner and items copied from compendium packs by uuid, with equipped, prepared and stack size set; a container such as a backpack brings its contents. Apply it with `apply-planned-change`, undo it with `undo-change`. It sits behind the new "Character creation" switch, and class advancement does not run (add the granted features by uuid) (Backlog `pc-creation-tool`).

### Player connector

- **Player route checks:** `/mcp/player` now offers protocol 2025-11-25, answers a request without a method with -32600, reports the dashboard's own version in `serverInfo`, and its header and tests now say that a bare 503 means "the table is not ready, try again". In dev-user mode the dashboard also ignores the dev user when `CF_ACCESS_TEAM_DOMAIN` is set but malformed, and it serves the wrapper on a local dashboard (the wrapper's service-token headers alone no longer count as "came through a proxy"; any other `cf-` header still does).
- **Config file logging:** entries the player connector file drops (incomplete, bad user id, a Client ID twice) and a Foundry user id shared by two entries are now logged once per change, and an unreadable file warns again after it was readable in between.
- **The /me connector card:** Copy works on plain http (select and copy fallback), the card shows an error with a Try again button instead of vanishing when it cannot load, "Copied" is announced to screen readers, the buttons are at least 2.25 rem tall, and an empty endpoint shows a hint.
- **Extension 0.1.4:** the wait for a tool answer is now 70 s (the dashboard gives a player tool 60 s; before, the extension gave up at 30 s). The release file `foundry-player.mcpb` must be rebuilt and replaced after the merge. The start-guard test now runs the child with a minimal environment and waits for it to close.
- **Tests:** the player route's rejection branches (bridge failures, no bridge, no player methods, a Client ID twice), the control-client method names and the test fixtures (no real GM name) are covered.
- **Wrapper hardening (0.1.2):** when the table cannot be reached at startup, the connector's own
  initialize answer now names one of the supported protocol versions instead of echoing the
  request. The first initialize, and the retry after a failed one, get at most 10 seconds. A failed
  restart of a lost session keeps the old session id so the next stale call tries again, and a call
  that starts during a restart waits for the new session. New tests cover tool calls after a failed
  initialize, the last reply at exit and a closed output pipe.
- **The Claude Desktop extension now starts:** Desktop loads the extension file through its own launcher, so the old start check (`require.main === module`) never ran and the extension showed "Not responding" and "didn't respond within 2 minutes". It now always starts; the tests set `FOUNDRY_PLAYER_NO_MAIN=1` to load it as a library, and a new test loads it through `require` and expects the `initialize` answer. Version 0.1.3 (player-connector-canary).
- **The /me connector card:** a failed copy of the Client Secret now says "Press Show, then select the value and copy it" instead of Ctrl+C on a hidden field, the error opens the card so it is announced, and the muted hints and labels are darker in the paper views.
- **Extension 0.1.5:** the re-initialize after a lost session waits at most as long as the first one (it could take 70 s). The planner replaces `foundry-player.mcpb` on the release after this merge.
- **Config logging:** the second startup warning says the team domain is "not set or does not parse", and the dropped-entry warnings repeat when the same file comes back after an unreadable spell.
- **The helper's instructions now travel inside the player extension:** the connector (0.2.0) sends the D&D helper's ground rules as the MCP server `instructions` and adds one local tool, `get-helper-guide`, that returns each flow (character creation, level-up, sheet check, rules question, plan note, and the player's make-a-character and join guides). The text is built from `tools/dnd-helper` into `server/guide.json` in both the generic and the per-player extension; it holds no book text and no secret. A player no longer has to upload the skill zip or switch on Code execution; the zip still works as an extra. The player guide (EN and DA) drops those steps. Not yet confirmed in Claude Desktop itself: whether it shows `instructions` to the model (the tool route does not depend on it).

### Releases

- **The release lists the player files:** the release workflow builds `foundry-player.mcpb` and `foundry-dnd-helper-player.zip`, attaches them and lists them in `SHA256SUMS.txt`. Set the Actions variable `FOUNDRY_PLAYER_ENDPOINT` to pre-fill the extension's address field.

### Players

- **Remote player connector:** a player can add the table as a Claude custom connector by its web
  address and sign in with their own email (Cloudflare Access Managed OAuth), with no file, Client ID
  or secret. `/mcp/player` accepts the app token of the new "Player remote" Access application next
  to service tokens, maps the verified email to one non-GM Foundry user from the player config file
  (`appAudience`, `emailPlayers`, `remoteEndpoint`), serves the same five read-only tools and refuses
  a GM or unlisted email with a bare 403. My character shows the address; the extension download
  stays as the fallback.

### Tests and tooling

- **Actor Studio pin check:** `npm run studio:pin-check` downloads the release that Pi stage 13 pins and compares its sha256 with `PINNED_SHA256`, so a typo in a pin shows before the Pi run. CI runs it as the `studio-pin` job on a pull request that changes stage 13 (and on every push to main). Backlog `studio-pin-sha-check`.
- **Actor Studio hit point comparison:** the Rogue's level 10 counts as an ability score increase level, a Constitution shortfall on top of a per-level hit point effect (Draconic Resilience, Tough) keeps its own finding instead of hiding behind the effect's SYSTEM finding, `conRiseExplains` has its own unit test, and a stale test comment is fixed. The fork-side items of `studio-hp-lows` (catchUpHitPoints) stay open.

### GM docs

- **Updating the Claude Desktop client:** the connect guide (EN and DA) now has an "Update the client" section: install the newest installer over the old one, then ask Claude "Run get-preflight" and look for the green row "Claude Desktop connectors are up to date". An old client hides newer tools without an error, so this is the check for a GM who finds tools missing.

## v0.28.0 (released 2026-11-08): per-player Claude connectors, a read-only player tool set, a Claude Desktop extension and player skill, Actor Studio fixes

Wire contracts: module id, socket channel, settings namespace, method prefix and ports (31414 to 31416) are unchanged. Additive only: a sixth tool set `player` (five read-only tools), the control messages `list_player_tools` and `player_tool`, the bridge query `playerRead`, and the dashboard endpoints `/mcp/player` (off unless `FOUNDRY_AI_PLAYER_CONNECTOR=on`) and `/api/me/connector` (a player's own Client ID and Secret on `/me`; answers `enabled: false` when the connector is off).

### Actor Studio fork (2.10.5-aitool.8)

- **Take Average:** with the forced-average switch on, a hero levelled from 1 to 2 now records the average, not the roll (the fork sends real input and change events to the dnd5e 6 checkbox).
- **Magic Initiate:** a Sage, Acolyte or Guide background offers only the Wizard, Cleric or Druid spell list; a freely chosen Magic Initiate still offers all three.
- **Spell ability:** the casting ability picked on the first spell step of a feat or lineage is carried to the second step.
- **Cantrips:** the Spells tab counts cantrips that effects add, so a Thaumaturge cleric sees 4 cantrip slots at level 1 (level-up flow not checked live).
- **Focus lists:** the holy, arcane and druidic focus lists show only the matching focuses (checked live for the holy focus).
- **Open:** a focus picked on the Equipment tab is lost when switching to another tab and back; cause not found yet. The fork release and the stage 13 pin follow in a later Pi sitting (fork PR Gnuminator/foundryvtt-actor-studio#1).

### Tests

- **Campaign copy test server:** `scripts/test-env/campaign-copy.ps1` pulls the live Curse of Strahd world, the dnd5e system and the modules from the Pi (read-only) into `C:\FoundryCampaign` and runs it on `http://localhost:30004`, so campaign-specific problems can be fixed and tested off the live server. See `docs/dev/CAMPAIGN-COPY.md`.

### Dashboard

- **Live words sweep:** code comments, test titles, the damage demo take's step label and docs now use the names on screen: Tool Runner, Live Feed and Combat Tracker. The header button's component is called `GmActionsButton`. Comments, labels and docs only; nothing behaves differently.

### Tooling

- **Tool pointers name the set:** where a tool description points to a tool in a set that may be switched off, it now names that set: Core and Prep descriptions point to Build and Play tools (`get-compendium-entry-full`, `list-creatures-by-criteria`, `get-token-details`, `get-chat-log`, `get-recent-events`), and Play points to `get-session-log` (Prep). Pointers into Core stay bare, since Core is always on. `list-recent-changes` is titled "List applied plans".
- **Changelog fold:** every heading that starts with "Pi" or "Orange Pi" is filed under one `### Orange Pi`, so Pi entries no longer end up under four headings.
- **Board report:** the Pi stage 16 failure hint lists the `deployed` key among the accepted report keys.
- **Release notes v0.27.0:** the wire-contract line names the settings namespace and the new `deployed` board key, and the headline no longer repeats "Pi" and "lows".
- **Script entry guard:** `changelog-fold.mjs`, `checks.mjs` and `drift-check.mjs` decide whether to run with real paths (case-insensitive on Windows) and exit 1 when started under their own file name from a different file, the way `lane-merge.mjs` does, so a junction or drive-letter case no longer turns into a silent exit 0. `changelog.d/README.md` says item and PR references go in the bullet, not the heading tag.
- **Visual baselines helper:** the branch head is read from the exact `heads/` ref (a tag of the same name cannot answer), the run picker no longer hides the wrong-branch refusal, log names carry a short hash (`a/b` and `a_b` differ) and a failed log write no longer stops the run. Tests cover the log name, a run without a branch and the script start.
- **Docs:** the Pi stage 16 paragraph in `PI-SETUP.md` names the `deployed` report object; the changelog fold comments mention the Pi rule.

### Module

- **Player page:** a player who skipped the name pick still sees the "Pick your name" hint on the empty handouts list, and the header button hides when there is nobody to pick.
- **Link state:** a late settle of an older link-state write no longer overwrites the record of a newer one.
- **Recorder:** the secret key is also redacted after a colon, a space before the value, or in quotes; the silence message counts from the last packet after an unmute or a reconnect.

### Orange Pi

- **Stage 23:** the two cleanups of a failed `daemon.json` write cannot stop the script silently, and "wrote" is printed after the read-back.
- **Stage 24:** the `$` and backslash rule for env values is documented in the script header and in `deploy/pi/README.md`; the rollback and down scenarios now use a relative value with a `$` and start a stack first, so they prove the way out is never blocked.
- **Seven-book baseline:** a test for a renamed source with a copy that lacks the baseline flag; clearer comments.
- **Player connector on the Pi (stage 30):** `30-player-connector.sh` installs the players' login table (`player-connector.json`, foundry 0600), turns the player endpoint on for the dashboard and the bridge through a drop-in and its own env file, and adds the player host to the dashboard's allowed hosts. It checks that `/mcp/player` answers 401 with no token and that ports 31414 to 31416 listen as before. It changes no unit, port or GM connector; DRY_RUN, CHECK and UNDO modes; it refuses if a dev user is set (player-connector-pi).
- **Cloudflare side from the PC:** `scripts/pi/player-connector-cloudflare.mjs` plans (read-only) or applies the four player service tokens, the Access application with a service-auth policy only, the tunnel route limited to `/mcp/player`, and the DNS name, and sends the secrets straight to the Pi without printing or saving them.
- **Plan B restore keeps an app folder:** if the final rename of the freshly unpacked Foundry app fails (a file lock), `restore.ps1` retries three times, then moves the old app folder back and says where the new one is, instead of leaving none.
- **Stage 26 UNDO:** an unreadable saved file now stops the undo with a message, instead of reading as "key absent" and dropping all six keys.
- **Seven books trim:** the dry run's "packs the real run hides" line now includes `dnd5e.items` and `dnd5e.monsters` when a copied creature links into them.
- **Docs:** the runner gate, stage 27 and stage 26 sections of the Pi setup guide describe the session-end cutoff, the busy-port check, the UNDO rerun and the six managed keys.
- **Game-night watch: the stage 29 check runs again.** `CHECK=1` stopped with "not found" because Node itself reads
  `--env-file` anywhere on the command line, so the watch's comma-joined list never reached the watch. The flag is now
  `--env-files`.
- **Game-night watch: fewer false alarms and clearer failures.** A night that is still marked open but quiet for 2
  hours, with Foundry down (the 04:30 backup), no longer alarms; the end post says "the session has ended or has gone
  quiet"; the recorder probe tells "not running" from "cannot tell"; a settings problem (a bad number or address, or a
  public address on plain http while the Access token is set) stops the service for good instead of restarting it every
  ten seconds; an unreadable session answer is logged once; stopping the service cannot post a message twice.
- **Stage 29 waits for the watch.** After the start it waits for the "watching" line and fails loudly when the unit
  stopped first. `set-discord-token.sh` and stage 26 restart the watch after a token or channel change. The container test
  covers the restart rules with a fake systemd.

### Player connector

- **Per-player login (D-136):** the dashboard serves a read-only `/mcp/player` endpoint that is off
  unless `FOUNDRY_AI_PLAYER_CONNECTOR=on`. Each player is a Cloudflare Access service token; the
  dashboard checks the signed token against the player application, maps its Client ID to one
  Foundry user from the Pi's `player-connector.json`, and runs the five player tools for that user
  only. A GM login, an unknown token or a user Foundry does not list as a player gets a bare 401
  or 403.
- **Your Claude connector:** a player's own `/me` page shows their Client ID and Secret with copy
  buttons, never anyone else's.
- **Login and network problems now show a reason:** when the table refuses the login or cannot be
  reached, the extension still starts in Claude Desktop and offers one `connection-status` tool that
  says what is wrong, instead of Desktop showing only a generic failure (item
  player-connector-desktop-load).
- **Wrapper and player skill review fixes:** the player connector now treats a 200 reply with no
  result or error as unreadable, asks the player to paste the Client ID and Secret again when they
  hold a stray special character, shares one new session between calls that go stale together,
  passes on a JSON-RPC error from that restart, flushes the last reply at exit and leaves quietly
  when Claude Desktop closes the pipe. The player skill drops server and module provenance text
  and its unused project instructions, and builds are checked against the player tool set in
  `tool-sets.ts` and against the pages `SKILL.md` names.
- **Desktop extension for players:** `npm run player-connector` builds `foundry-player.mcpb`, an
  extension for Claude Desktop that forwards MCP requests to the read-only player endpoint over
  HTTPS with the player's own Cloudflare Access login. The two login values are kept as sensitive
  settings and are never printed or logged; refusals, a missing network and timeouts come back as
  plain text. The player skill and install guide are separate items (D-136).

### Tools

- **Player tool set (backend half of the player connector):** a sixth tool set `player` with five read-only tools (`get-my-character`, `get-my-level-up-options`, `search-books`, `find-book-entries`, `get-book-entry`) for a player's own Claude Desktop. It is never served on stdio and has no `call_tool` route: it runs only through the new control message `player_tool`, whose Foundry user id comes from the message (the dashboard's `/mcp/player` route), never from the tool arguments. The new bridge query `playerRead` checks every actor (owner) and pack (observer) with that user, drops Adventure packs, world journals and actors, `dnd5e` and the Books pack, caps excerpts and entries, and a last-line filter hides any book result that names Strahd, Barovia, Ravenloft, Tarokka, Ireena, Vallaki, a live Tarokka card or a term from an optional Pi config list (D-136; player-connector-set).

### D&D helper

- **Player edition of the D&D helper skill:** `npm run dnd-helper` now also writes
  `foundry-dnd-helper-player.zip`, the same flows (create, level up, rules, sheet check) on the
  read-only player tool set only, advise-only, with a labelled pointer to the Dungeon Mister 2024
  guides for "which is best" questions. Build tests check that it names no GM tool; the pages hold no Foundry rules markup
  and are capped in size. New player guide `docs/player/dnd-helper.md` (D-136; Backlog player-skill-zip).

## v0.27.0 (released 2026-11-07): an Assistant GM watchdog, a game-night watch on the Pi, resuming an unfinished character, one player pack per type, seven-book baseline fixes

Wire contracts: module id, socket channel, settings namespace, method prefix and ports are unchanged. Additive only: `get-play-session` reports `mode` (`live`, `paper` or `null`), and the Pi board report gains a `deployed` key.

### Module

- **Resume an unfinished character (Actor Studio fork 2.10.5-aitool.7):** a player who closes Actor Studio or reloads the page in the middle of the advancements no longer loses the character. A box on the next page load, or an orange bar on the sheet, reopens Actor Studio and asks only the choices that were not finished. The player guide's "You closed the builder halfway" row says so. Stage 13 now pins `2.10.5-aitool.7`; until stage 13 runs on the Pi, the guide text is ahead of the Pi.

### Orange Pi

- **Assistant GM hang watchdog:** the headless Assistant GM browser now pings its own page every 15 seconds and restarts when the page has not answered for 2 minutes, even while the module socket is up (a frozen page keeps its socket, so the 2 minute no-socket check never saw it). It shares the link check's cap of three restarts in six hours and can be switched off with `GM_PAGE_WATCH=0`. New Pi stage 28 (`28-gm-watchdog.sh`) installs the new driver with a backup, an undo and a read-back; tested with a frozen page in the ARM64 container test.
- **Seven-book baseline lows (stage 22):** a refresh puts the replaced copies back when its create fails; a rename in a kept pack and a copy made before the `baselineCopy` flag are refreshes instead of a stop; the undo scans the journals for links it could not point back before it shows or hides a pack, and logs what it restored; the check fails on a missing source pack, and an undone baseline is not called half-finished for a link no copy backs; a new world pack is created hidden; a baseline before the trim is refused, in a dry run and in a real run; name-form `@Compendium[pack.Name]` links are counted in the dry run; the HALF-FINISHED advice no longer appears after a run that finished; the trim check treats the hidden kept packs as known once the baseline is applied; the undo warning in stage 22 describes the undo. The tests build the combined check file from the stage script and cover a real run that fails after the journal rewrite.
- **Seven-book baseline, review lows (stage 22):** an undo that stops on its journal scan now names the next step (rerun the undo or the baseline) and counts pages, not links; the refusal before the baseline names both causes (trim not run, or MODE=delete already ran) and a dry run refuses too; a copy whose id moved between kept packs is refreshed, and the rename exemption needs the same source pack; a typed link to an unmapped id is no longer counted as a name-form link. New test assertions cover the partly-pointed-back undo, the short create and failed put-back, and the undo warning in stage 22.
- **Stage 24 reads `.env` literally only after a check:** a `$` or a backslash in a `deploy/pi/.env` value of the seven stack names (ports and folders) is refused for `up` and `cutover`, because compose reads those differently from the live-folder check. The `down` scenarios now check the exit code and that nothing is left running.
- **Stage 23 writes `daemon.json` safely:** through a `.new` file that is checked and moved into place, a broken file is removed before the stage stops, and `docker info` is asked with a timeout. New scenarios cover both stop paths and the retry loop.
- **Remote-command guard:** the ask message and the code comment now say "stopping, restarting or removing containers", matching what the guard asks for.

### Fixes

- **Visual baselines helper with several lanes at once:** `npm run visual:baselines` now takes only a
  run for its own branch, refuses a run or artifact from another commit than the branch head at
  dispatch, and writes its output to a per-branch log in the temp folder.
- **Attack through use-item:** a `rollAttack` without a target now stops before anything is used, an unresolved target stops before any target is set, and an attack activity that cannot be used is skipped.
- **Link notices:** only the chosen bridge user, with the right to change world settings, shares a lost or back notice; a failed write is tried again next time.
- **Voice recorder:** the key redaction in debug lines covers every value shape, and a reconnect no longer reports every silent speaker at once.
- **Player page:** the empty-handouts line only says "Pick your name" when there are names to pick, the name button is easier to tap, and the concentration reminder says it can be dismissed.
- **Messages and docs:** leftover "MCP Bridge" wording now says "Foundry AI Tool", players get "Ask your GM" for known failures, and the docs name the switch "AI Tool: Allow Write Operations" in full.
- **Pi compose and Docker stages, review lows:** stage 24 now fails closed when `realpath` cannot check the data folders, compares both stack folders against both live folders, strips quotes from `.env` values, refuses relative data folders, and asks for a quiet table whenever the project is the live one. Stage 23 creates `/etc/docker`, stops if `daemon.json` is missing after the write, reads `LiveRestoreEnabled` back after the reload and names the file in its dry run. The Pi command guard also catches docker's global options before `compose`, and any `TEST_ALLOW_CUTOVER` value. New tests pin the stage 16 docker.service gate, the cutover order and a dangling browser profile lock; the Cloudflare Access policy page now reads exactly as the dashboard behaves.
- **Tooling lows from the #834 reviews:** the keep-green runner's skip message names the file it
  checks (`node_modules/.package-lock.json`), its tests cover a leftover old install, and the
  test-coverage runner comment and the locked-pass voice-stack test are tightened.

### Discord

- **Release posts in English:** the posts in #changelog and #dashboard-changelog are now written in English, and the Pi deploy line reads "The server now runs vX.Y.Z." RELEASING step 7 and the announce docs say so. A Pi that should post the new line needs stage 5 rerun on a new release tag.

### Dashboard

- **Party drawer fields:** the Notice DC box and the Party selects are now 2.25rem tall, so they are easy to tap.
- **Tests:** the Who would notice skill pick is checked to stay read only, to survive a reload and to fall back to all three on a bad stored value; the Attack toast is checked to use the form's own weapon and target names when the module answer has none. The Who would notice story clears its stored choices.
- **Attack form fixes:** the form shares the combat strip's one-write lock, Cancel and Escape do nothing while an attack runs, a failed weapon read shows its error, and a vanished attacker falls back to the default one.
- **World switch:** a feed read that was out when the world switched no longer writes the old world's cursor or events, and a fight read still out no longer brings the old fight back.
- **Smaller fixes:** the live strip's Undo title matches its label when a change has no summary, the header says "reconnecting" instead of "reload the page" when the stream goes quiet, and the "?" detail button has a 2.25rem hit area.
- **Live words, leftovers:** the GM Actions header tooltip uses one grammar ("GM Actions is on", "End session turns the switches off"), the Live Feed list is announced as "Live Feed events, newest first", and the GM Actions story and code comments use GM Actions and Tool Runner. Labels and comments only.
- **One word each for the live screens:** the list of who acts when is **Combat order** on the dashboard strip, the ribbon and the player page; the event column is **Live Feed** (the player page said "Session feed"); the header line and its tooltips say **GM Actions** (it said "Live play", while buttons and toasts said "GM Actions"); the drawer and its Advanced menu item are both **Tool Runner** (the menu said "Tools"). Only labels, text and docs changed, in English and Danish; the separate "AI Tool: Live play (writes)" setting keeps its name.
- **Who would notice, one skill at a time:** the Party drawer's "Who would notice" row has a Skill list (all three, Perception, Investigation or Insight), remembered in the browser, and a story for it. Still read only and off until the module setting is on.
- **Attack form polish:** the success toast now reads "Attack sent: Brannoc with Handaxe at Wolf. The roll shows in the feed." instead of claiming the attack happened. The form's note says Undo in Recent Changes gives the spent ammunition back. The attacker pick no longer jumps back when a defeated attacker returns. After a world switch the module-error re-read also happens when the read that was out fails.

### MCP tools

- **Look-alike tools say which to use:** the descriptions of list-changes / list-recent-changes, undo-change / plan-undo-changes, get-compendium-item / get-compendium-entry-full, get-token-details / get-token-positions, and get-session-log / get-recent-events / get-chat-log / get-combat-play-by-play now say when to use them and point at their twin, so Claude picks the right one. Descriptions only: no tool is renamed or merged.
- **`get-play-session` reports `mode`:** `live` or `paper` while a session is open, `null` when closed (the Pi watch skips
  paper nights, when Foundry is closed by design).

### Pi

- **Stage 24 reads `deploy/pi/.env` like compose:** a trailing `# comment` and spaces around a value no longer slip a live data folder past the refusal, and a shell value that is set but empty is no longer replaced by the `.env` value. The "must be an absolute path" rule now applies only to `up` and `cutover`, so `down` and `rollback` are never blocked by it.
- **Stage 23 checks what `daemon.json` says:** it looks for `live-restore` instead of only that the file exists, and asks `docker info` a few times after the reload.
- **Remote-command guard:** docker's `--tlscacert`, `--tlscert` and `--tlskey` options no longer hide `compose down` or `docker rm` from the ask rule. The guard also asks for `docker restart`, `docker container restart`, `docker compose restart` and `docker compose up --force-recreate`.
- **Deployed-state check, fewer silent passes:** `deploy/pi/deployed-state.sh` asks Docker only while `docker.service` runs (a
  stopped daemon is no longer started by the check) and warns when Docker is installed but not running or `docker ps` fails;
  a quoted empty env value (`NAME=""`) counts as missing; the Assistant GM helper hash now comes from the release tag's (or
  main's) git object and the line says which. `deployed-state.ps1` warns when no release tag comes back. Tests record every
  stub call and fail on anything but show, is-active, ps or inspect.
- **Pi health on the board:** stage 16's hourly report gains a `deployed` object (deployed ref, missing env names, libicu,
  compose containers' state, health and restarts; names and states only). The board endpoint must accept the new key before
  stage 16 is run again on the Pi.
- **Compose stage lows:** `MODE=up` is refused on any live port and on the live data folders, `--wait` covers only foundry,
  bridge and dashboard, a dry run writes no log, the cutover record is written through a temp file and cleared after a rollback,
  `docker info` has a timeout, stage 23 sets `live-restore`, the Assistant GM container clears stale Chromium `Singleton*`
  locks, and the guard hook asks before `docker rm`, `kill`, `system prune`, `compose down` and `TEST_ALLOW_CUTOVER=1` on a host.
- **Actor Studio fork `2.10.5-aitool.7` pinned in stage 13:** `13-player-creation.sh` now installs the fork release `2.10.5-aitool.7` (checked against its `module.zip` sha256), which adds a Resume button for a character build that was interrupted by a closed window or a reload. Nothing changes on the Pi until the stage is run with the user's OK after a `dietpi-backup` snapshot.
- **Game-night watch on the Pi (stage 29):** `scripts/pi/remote/29-gamenight-watch.sh` installs the watch as a service
  that idles until a play session is marked, then checks Foundry, the dashboard's `/api/health`, the bridge link to
  Foundry's module, the Discord recorder and (with a Cloudflare Access service token read from an env file) the public
  address. It posts to `#gm-bot` when it starts, on every state change and when the session ends. A paper night is not
  watched. The stage has a dry run, a check and an undo, and an ARM64 container test.
- **No address in the watch's posts:** the PC watch's `--post` messages no longer name the Foundry address, and the
  address in its log drops the query string and fragment; every post goes through a scrub for http(s) addresses.

### Docs

- **Cloudflare Access policy:** notes that a request is refused when `PLAYER_DASHBOARD_TOKEN` is set and not presented.
- **Access policy:** the security notes say the dashboard verifies the Access token itself and ignores the plain email header;
  `PLAYER_DASHBOARD_TOKEN` only takes effect with `GM_DASHBOARD_TOKEN` or `GM_EMAILS`.

### Tooling

- **`npm run green`:** the `installIsFresh` comment and test name now say exactly what the freshness check catches.
- **Changelog fold files repeated headings under one:** `changelog:fold` now compares section headings
  by their base, so several `### Tooling (...)` fragments land under one `### Tooling`, and Testing, Test
  kit and Test environment land under `### Tests`. RELEASING also says to mention additive dashboard
  `/api/health` fields in the wire-contract line and to word the headline differently from the last
  release.
- **Orphan story baselines are caught:** the story shots (`stories.spec.ts`) now fail when a baseline
  PNG has no story that produces it; the leftover `components-combat-strip--combat-buttons-on.png` is deleted.
- **Test and tooling lows:** the coverage check only counts `test_*.py` files under `tools/*/tests` as run, the local install check reads `node_modules/.package-lock.json`, the session-notes test-only voice stack notice is tested and printed after the lock check, and the announce tests use English samples and check the deploy post text.

### Orange Pi and Plan B

- **Seven-book check counts a hidden linked pack as drift:** `MODE=check` of stage 22 reports a hidden dnd5e pack that kept entries link to (`open`), the copied-SRD link line names the packs the real run hides and scans creature features, and PI-SETUP matches. The backup restart wait variable is now `FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES`.
- **Runner gate and stage 27:** a player join older than the world's newest session end no longer holds the GitHub runners. Stage 27 accepts only grep exit 0 or 1 and checks the token line survived, reports a busy port in a dry run, and an UNDO rerun restarts a dashboard that still carries the status URL.
- **Stage 26 UNDO only rewrites its own keys:** the saved copy goes through a temp file, UNDO puts back only the six keys the stage set (a token changed since stays), a clean rerun is not refused while players are online, a restart on rerun checks `/record` again, and the stage warns when the dashboard address is not port 3000.
- **Plan B unpack:** Foundry is unpacked into `app.new`, checked, then renamed, so a failed unpack never leaves a half app; tar output on exit 0 is shown as a warning, and a `.bin` complaint only counts when the link could not be created.

### CI

- **Fewer dashboard screenshots:** the dashboard-visual shards photograph each screen in the neutral
  theme only and skip the screenshots of Veil stories, except `ui-` primitives, phone stories and
  the heal form. Axe still checks both themes and every story. Since sharded CI began on
  2026-10-30 no screenshot comparison caught a real bug; 41 of 56 failing runs were baseline
  updates. 42 screen baselines and 35 story baselines are gone. No longer covered by any shot: the
  Veil theme at 1080 and 390 wide, and page-level Veil rules (moment tab glow, mist background).

### Pi stages

- **One player-facing pack per type:** stage 22 gets `MODE=baseline` (and `MODE=baseline-undo`). A reviewed GM script, `seven-books-baseline.js`, copies the kept entries into `world.player-classes`, `-species`, `-backgrounds`, `-feats`, `-spells` and `-items` with the same ids, rewrites the Compendium links in the copies and in the class and spell-list journal pages, and only then hides the old packs. Dry run first, a second run changes nothing, `MODE=check` also checks it, and the undo deletes nothing. Stage 13 points Actor Studio at the six packs once they exist and are open to players. Not run on the Pi yet (needs a snapshot and the user's OK).

### Tests

- **Kit scenario `studio-resume`:** the kit's player starts a Fighter in Actor Studio, is cut off in the middle (a page reload, then the X button), and resumes through the login dialog and the orange bar on the sheet. The finished character is judged like a normal level-1 build; the saved picks are gone and no second actor was made. Needs Actor Studio 2.10.5-aitool.7.

## v0.26.0 (released 2026-11-07): bridge logs that survive restarts, a Pi runner gate that counts players, token rings, Foundry setup tools, many review lows

**Unchanged:** the module id, the socket channel, the `foundry-mcp-bridge.*` method prefix, the settings namespace and the WebSocket port 31415. **Added:** the tool `plan-token-rings` (options `tokens`, `scenes`) and the module query `foundry-mcp-bridge.planTokenRings` (a read; its plan applies through the guarded write); the module setting "AI Tool: Token rings (writes)", off by default; the areas `module`, `user` and `ownership` of `plan-foundry-setup`; `get-preflight` `action: "pumps"`; an optional build id in the connector's `hello`; the bot's opt-in status endpoint. The module write gate now lists the methods that make no change-journal record. **Changed:** the client-stored diagnostics key is now `foundry-mcp-bridge.diagnosticsWorld` (the old key is migrated; the namespace is the same); "AI Tool: Rules check" is on by default in a fresh world. **Removed:** the unused control call `wrapper_status`. Update the module and the bridge together: with an older module, `plan-token-rings` fails and a v0.26.0 bridge refuses module or ownership reads.

### Tests (studio-fighter17-hp)

- **Actor Studio hit points:** the test kit's one open Studio finding, a level 17 Fighter ending at 145 of 157 hit points, comes from the system: a Constitution increase raises the maximum for every level (2024 book) but only the new level's hit points reach the current value. The kit now gives such a shortfall (level 4 or more, a positive Constitution modifier, no more missing than level times modifier) its own finding id and expects it for Actor Studio builds before `2.10.5-aitool.6`, the fork fix that keeps a full-health hero at full health after a level up (fork branch, not released). Any other hit point shortfall stays a new STUDIO finding.
- **Module pages say `2.10.5-aitool.5`:** the foundry-modules skill table and the Actor Studio page match what stage 13 put on the Pi, and mention the Select Spells window.

### Tooling (review lows of #740, #792, #794, #816)

- **Test coverage check:** reads `git ls-files -z` (non-ASCII test names no longer vanish), keys its
  runner list on the real vitest include patterns, and counts a Python test only when its tool
  folder has a `pyproject.toml`; the header lists what it cannot see.
- **Local green:** skips `npm ci` for the Livekit recorder when its `node_modules` is newer than
  the lockfile; the `usage-week` step is called `dev-scripts`.
- **Test environment:** the world.json version bump swaps the file in one step; the session notes
  pass logs a line when the test-only `FVTT_VOICE_STACK` override is set.
- **Weekly usage report test:** the lane-line test uses UTC times and covers 22:59:53Z and 22:59:54Z.

### Test kit

- **The module archive drops the pins of dropped modules:** `rehearse.mjs archive` now removes the pins of the modules on the Strahd list's `dropped` list from `pinned.json` (their files stay in the archive), so the Pi stage does not install them.
- **The roll request card sweep** looks for dnd5e's own label ("Strength Ability Check") and still finds the card after the player has rolled and the card has been rewritten.
- **Advancement names:** the kit reads an advancement's `name` before its old `title`.
- **Known upstream module findings:** the module list in `scripts/modules/expected.json` now covers Actor Studio's level-up trace lines and "FSM not in idle state" warning and dnd5e 6's "Advancement title moved to name" notice, so `module-load` no longer fails on them.
- **Console errors are blamed on the right module:** the kit follows the first stack frame that is not
  the bridge's own console wrapper, instead of any bridge path in the message or source. The
  real-character-flows scenario cleans up more safely (each undo on its own, poison on both
  actors, the side scene removed if its creation throws) and checks more (timed change still
  undoable after turns, the 0 HP rider, the usage card that names the target).

### Pi and Plan B scripts (backup-truth, planb-honest-output)

- **A backup that leaves Foundry down now fails:** the nightly restic script waits for
  `foundry.service` to be active and answering after its restart (about 120 seconds, see Pi below) and ends with an ERROR line and exit 1 if it is not.
  Needs a Pi run of stage 6 to take effect.
- **The PC's pull scripts judge the backup by the snapshot's age:** a copy of a week-old snapshot no longer
  counts as fresh (it is not recorded on the Pi, so the stale-backup DM can fire), and an unplugged backup
  drive is logged to `%LOCALAPPDATA%\foundry-ai-tool\pull-fallback.log` instead of failing silently.
- **Stage 16 board report** adds the age of the newest `dietpi-backup` snapshot, whether `foundry.service` is
  active and the clock (NTP state and offset). Needs a Pi run of stage 16.
- **Bridge vault backup:** the comment no longer promises a bot alert that does not exist.
- **Plan B output is honest:** `start.ps1` says it is waiting up to 30 s for Foundry's data lock, ends every
  failure with one `FAIL:` line and exit 1, and prints no literal `<domain>` placeholder; `check.ps1`
  reports the module link as unknown behind a login and reads the tunnel's current state; `restore.ps1`
  refuses a newest backup over 36 hours old unless `-AllowOld` (`-Force` stays for the played-data refusal only).

### Process

- **Lane heartbeat retired:** `scripts/lane-beat.mjs`, its test and the `lane:beat` npm script are gone, as are the Heartbeat section and the per-milestone handover rewrites in the `lane` skill. The PM board reads PR, CI and review state from GitHub, so a lane's vault commits are the claim and the `- progress:` line.

### Tests (captured-shapes)

- **Captured Foundry shapes:** `scripts/test-env/capture-shapes.mjs` records the data paths and types of real Foundry 14 / dnd5e 6 documents from a test server as JSON next to the Foundry mock, and a contract test fails when the mock's documents drift from them (the known gaps are listed in the test and only shrink).
- **Shared change summary:** the bridge's change list is written once from the real change history into a shared fixture that the bridge test, the dashboard's Recent Changes tests and the dashboard's fake bridge all check against.

### Discord

- **Release posts split by reader:** `announce.mjs dashboard <text>` posts to the GM-only #dashboard-changelog (`DISCORD_DASHBOARD_CHANGELOG_CHANNEL_ID`) and may mention only the GM role (`DISCORD_GM_ROLE_ID`); #changelog posts still mention nobody. RELEASING step 7 says which lines go where.
- **The recorder tells the GM when audio drops:** the bot now posts to the GM channel (`DISCORD_GM_BOT_CHANNEL_ID`, else `GAMENIGHT_WATCH_CHANNEL_ID`, else the voice channel) when a speaker has had no audio for 5 minutes, a stream or the voice connection errors, a rejoin fails from attempt 3, or the bot restarts after an unclean stop. `/record status` shows the voice connection and the age of each speaker's last packet. Stray errors are logged and reported instead of silently ending the process, and the voice debug log hides session ids and endpoints too.
- **Dashboard posts:** `{gm}` in a `dashboard` text becomes the GM role mention, the role id is trimmed, and RELEASING and the README say the role needs "Allow anyone to @mention this role".

### Tooling (checks-single-list)

- **One list of checks:** `scripts/checks.mjs` now holds every CI command, `npm run green` step and drift-check
  guard once, with a name, a group and the drift flags. `green.mjs` reads its steps and heavy list from it;
  `green.test.mjs` parses `ci.yml` with a YAML parser (`js-yaml`, now a dev dependency) and fails when CI and the
  list differ, and when `drift-check.mjs` stops matching the list. `node scripts/checks.mjs --list` prints it.

### Fixes

- **Combat create guard:** when the Combat class inherits `_onCreate`, the guard now looks it up
  on the parent prototype on every call, so a patch registered after ready is not skipped.
- **Starting a fight no longer logs an error on open clients:** a fight started with plan-combat-change start (created already begun, round 1) made Foundry's `Combat#_onCreate` throw "Cannot read properties of undefined (reading 'round')" on every open client. The module now gives such a fight the state of one that has not begun, so the start of round and first turn events fire. Undo of End combat brings the fight back without replaying any round.
- **A direct write right after an AI change is its own change:** Next turn, initiative, rests and the other direct writes that change documents now end the change group first, so within 3 seconds after an applied AI change they show as their own entry in Recent Changes (and can be undone on their own) instead of hiding under the AI change.
- **Play log gaps, honest wording:** a recording gap caused by the link to Foundry being down now
  says the events were read back when the link returned, instead of "some events may be missing".
  The pre-flight "Session and play log recording" line shows local times (HH:MM), mentions the gap
  marker only when a recent gap is listed, and no longer says the logs are "switched off" when
  nothing is recording.
- **Event pump:** a full batch that still holds the saved boundary event is no longer taken for a
  ring wrap (nothing was lost); "not recording" clears when the link returns even if the event
  read then fails; a link-down line is no longer written next to a ring-wrap line for the same break; a failed log or state write can no longer produce a second, inverted link-down line.
- **Module:** the live window's "Try again" clears the old answer before showing the panel again.
- **Test server finds the newer portable Node:** `start.ps1` looks in `%LOCALAPPDATA%\node24` for a Node that fits Foundry's `engines.node`, so Foundry 14.370 (Node 24.22.1 or newer) starts when the node on PATH is older.
- **Tarokka table:** a typed flip line is kept even when the reading fetch after the apply takes
  more than two seconds (the grace now counts from when the fetch began).
- **Dashboard header:** the live screen's Undo keeps its fixed width on a phone, the header button
  rule keeps `[hidden]` working, and the live play switch e2e spec checks `data-gm-actions` in
  every label test.
- **Docs checks, announce, test server start:** the docs:ui corpus skips Storybook fixtures; a bold name written as code no longer joins two bold runs; the announce settings trim each source before the file fallback; `tools/session-notes/auto.ps1` accepts `FVTT_VOICE_STACK` so its test can prove the fake transcriber ran; the test server's world "verified" bump now runs after the data-folder lock wait, writes `world.json` atomically, leaves `coreVersion` alone and warns when it cannot read the compatibility block.
- **Preflight counts older connectors against the registry's version:** the "older than the bridge"
  count and the "behind" flag now use the same current version.
- **Docs:** the control-call lists in ARCHITECTURE.md and `CONTROL_METHODS` now name `character_sheet`,
  `player_roll` and `player_portrait` besides the calls they listed, and say what `link_status` is
  for (the Pi health check). The Live Feed gets a "Roll rows" story so the roll rows show in the shots.
- **Review lows bundle:** the test kit's settings sweep now checks the rules check switch and its
  real default; "Previously on" sorts a restart number as a number, skips a summary file over 64 KB
  and its prompt says the summary is context, not instructions; PLAN-B asks for Node 24.22.1 or
  newer; the test server's portable Node lookup uses `%LOCALAPPDATA%`.
- **Player page:** the "Use the picture for" box under "Upload my portrait" is readable (grey text on
  the browser's white box failed the contrast check).
- **Review lows of PRs 795, 801, 803 and 804:** the Undo button's hover text matches its label and is empty while changes load; an ability score the twin lookup does not get shows "?" instead of a made-up 10; the plan-gone toast wording is tested; the session-event pump ends an outage window when the link returns, not when it is filed; the setup module cap refusal names the target.
- **Plainer messages and a steadier recorder:** roll-button errors tell a player to ask the GM instead of opening the browser console, and error text with a Foundry id in it is no longer shown as it is. The settings button now reads "Configure creature index". `mark-play-session` is marked "GM ONLY" like the other GM tools, and `plan-token-rings` says that undo is all-or-nothing and that disable is not the exact inverse of enable. The Discord recorder rate limits its "unexpected error" alert to one per 5 minutes, starts its run marker only after a successful login, clears it even when the shutdown throws, ignores a late packet from someone who left, hides the whole `secret_key=9,8,7` form in voice debug lines and stays quiet about silent speakers while the voice connection is down.
- **A finished roll card keeps its heading:** once a player rolls, the chat card reads "Roll for Mara: Perception, DC 12" like the request did, instead of "Roll Request: Perception Skill Check (Public)". Cards posted before this update rebuild the heading from the roll they stored.
- **Same-version connectors from another build:** the Claude Desktop connector now says a build id (a hash of its tool-set lists) in its hello, and `get-preflight` warns when a connector has the bridge's version from a different build. A connector from before this sends no build id and is compared by version only, as before.
- **The unused `wrapper_status` control call is gone:** nothing called it; `get-preflight` reads the connector list directly. `CONTROL_METHODS` now lists `hello`.
- **Docs say what can be undone:** the GM guide (English and Danish) says changes to actors, items, tokens, scenes, combat and journals can be undone, and music, folders, chat and rolls cannot. It also says which plans "apply without confirming" covers (damage, healing, temporary hit points, conditions, resources, scene dressing, starting a fight; not token changes or deletes). The dashboard README names Ask for a roll and the strip's Damage / Heal form as buttons that act at once.
- **Tests:** an ambiguous actor name in `plan-ownership-change` keeps its candidate list end to end, and every tool marked as a write starts its description "Direct write." (apart from apply-planned-change and undo-change).
- **Tooling review lows:** `tsc7.mjs` prints a spawn error or the signal that stopped the compiler;
  `typescript` is held at `~6.0.3` (typescript-eslint caps below 6.1) and the `typescript7` alias is
  pinned to exactly 7.0.2; the CI checks list flags `defaults.run.working-directory` too, and the
  gate's drift-check copy is guarded by a test; the screenshot README matches the `#status` mask and
  the private-handout locator is scoped; the CodeQL cache cleanup rechecks up to six times, 10 seconds
  apart, before failing on a cache that is still being deleted.

### Dashboard

- **Condition and End combat work inline on the combat strip:** Condition opens a row of condition
  chips under the action bar; a chip plans it with `plan-actor-change`, one plain confirm asks
  ("Set prone on Brannoc and Mira?"), and it applies with Undo on the toast and in Recent Changes.
  End combat plans with `plan-combat-change`, asks one plain question and applies, the same flow
  as the live strip's End combat (now one shared helper, `lib/endCombat.ts`). Neither opens the
  Tool Runner any more. GM Actions and live play gate them exactly as before.
- **Combat strip polish:** while one change runs, Damage / Heal, Condition and End combat wait and say "Another change is running"; two creatures with one name read "Wolf 1" and "Wolf 2" in the combat rows, the Condition question and the Damage / Heal button; the focus lands on the combat pane (or the During bar when the layout hides it) after End combat. The GM guide lists End combat's one-line question under destructive changes.
- **Scene mood panel polish:** the buttons no longer stay greyed out after Turn on, the unreadable-switches line no longer talks about live play, the click reloads the preset list if you switched scene, and the GM guide (English and Danish) has a Scene mood entry.
- **Health line:** a stream that goes silent for 45 seconds is closed and opened again by the page itself (a half-open stream after a sleep or a tunnel stall recovers without a reload). "Last update" ages from the server's clock, so a wrong clock on the viewing device no longer turns it amber. A screen reader hears which part turned red. The Recorder and Play log details open on a tap, not only on hover, and their times show on the viewer's clock. A pump error on the Play log dot says "errors", not "gaps".
- **Smaller stylesheets:** a few rules the old page used and nothing renders now are gone from `styles.css` and `moments.css`.
- **Scene mood buttons:** the During bar has a Scene mood button. It opens one button per mood preset saved on the viewed scene (`list-scene-moods`). One click plans the preset with `plan-scene-mood`, asks once with the plan's own summary, then applies it; the toast has Undo and Recent Changes lists the change. While GM Actions, Allow Write Operations or the module switch "AI Tool: Scene mood and music (writes)" is off, the buttons stay, disabled, and say which switch is off and where to turn it on.
- **Plainer error messages:** a plan or change id in an error is no longer rewritten as words; the "plan is gone" note now says it may have applied and to check Recent Changes; a lost link names the bridge ("Check that the AI Tool is running"), not Foundry; the "Query ... failed:" prefix is hidden; a dashboard-side 500 is marked `internal` and worded in plain words; a quick roll that got no answer from a proxy says "The answer did not come back." instead of "Try again"; the Ready-for-session note no longer says "Could not read the switches" twice; the player link routes no longer pass raw error text to the page. Error toasts keep their status or kind in the usage log.
- **Combat strip focus after End combat:** a stale focus request expires, the fallback target is the Start combat button (or the bar itself), and the quick path checks that focus really fell to the page. The initiative ribbon and the reaction buttons use the same numbered names as the rows ("Goblin 1", "Goblin 2"). After the scene changes under the Scene mood panel, focus goes to the first mood of the new list.
- **Help build:** the Danish heading warning also catches the same number of headings at other levels or in another order, and the tests for it can fail.
- **Express 5:** the dashboard server moved from Express 4 to the 5 line (with `@types/express` 5). The
  page routes now send `index.html` from its folder, so a build under a dot folder such as
  `.claude/worktrees` still loads.
- **GM health line:** the GM page (also the Foundry window B), the strip alone, the Live view and the Dashboard header show one line with four dots: Dashboard (this page's live link), Bridge, Foundry (with "down since" when it is away) and Last update. The server repeats the bridge status every 17 seconds, and a page that hears nothing for 45 seconds says it is not live. With no fight, the strip says "The bridge is away." when the bridge is away and "Foundry is away." when only Foundry is, instead of "No fight.", `/api/health` now reports the Foundry state, and a crash in the page shows a reload message instead of a blank screen.
- **A calmer header:** every control has the same height and stays on one row at 1280 px and wider (the health line has the row under it). The live play button is short ("Live play on", or "Live play off: Turn on") and lists what is off in its tooltip. "All set" is green instead of the danger red. The Theme picker has no caption above it. The Obsidian link is a labelled button. The live screen's header now starts with the same controls in the same order as the During header (Theme is no longer inside "More"), and its Undo button keeps one width. Below 900 px the title shrinks and the subtitle goes (the version stays).
- **Recorder and Play log dots on the health line:** the GM health line now shows a Recorder dot
  (a speaker with no audio for 5 minutes, a failed audio stream, the bot unable to get back into the
  voice channel) and a Play log dot (the session or play log not recording since a time, or a recent
  gap with records lost), each only while something is wrong, with the plain words on hover. A bot
  or bridge that does not answer shows "unknown" in grey, never OK. The Recorder dot needs the bot's
  new read-only status endpoint (`FOUNDRY_AI_BOT_STATUS_PORT` in the bot settings) and
  `DASHBOARD_BOT_STATUS_URL` in the dashboard; see `docs/dev/PI-SETUP.md`. `get-preflight` gained a
  quick `action: "pumps"`.
- **Old dashboard page references removed:** comments, stories, dev docs and test titles no longer
  describe the dashboard against the retired page. The repo-wide guard test for the old page is gone;
  the `/legacy/` redirect and its test stay.
- **Player page polish:** the connection badge is announced to screen readers, a concentration reminder shows a ✕ so it reads as dismissable, and a combatant with no initiative roll reads "not rolled" instead of "none". The me-route tests now pin the player-facing texts for the 501 and 502 answers.
- **Smaller fixes after review:** a "plan is gone, it may have applied" refusal now clears the form like any maybe-applied failure instead of keeping the draft (a second press would apply twice); more error toasts carry the failed call's kind or status in the usage log; the scene mood list only takes the focus back when it fell to the page; a failed player-link save or removal is logged; the play log dot mentions a gap marker only when a recent gap is listed.
- **2024 twin of a monster:** Advanced, "2024 twin of a monster" shows the 2024 SRD stat block beside
  the 2014 one (a world actor or a compendium entry) so the GM can pick which to run. A monster with
  no clear twin, such as Strahd or the wereraven, says so instead of guessing. Read only: nothing is
  converted or written, and the 2024 text is read from the dnd5e compendium when you ask.

### Discord bot

- **Recorder dot:** a stream error is dropped when that speaker mutes. A `FOUNDRY_AI_BOT_STATUS_PORT` that is not a port, or a port already in use, is now said plainly in the bot log.

### Module

- **No more "Cannot use 'in' operator to search for 'world'" error on page load:** the module kept the
  world of its saved error list under `foundry-mcp-bridge.diagnostics.world`, next to the list itself
  at `foundry-mcp-bridge.diagnostics`. A module that unfolds all browser-stored settings into an object
  (Monk's Player Settings does at `ready`) tripped over the pair and logged the error on every load.
  The world is now kept at `foundry-mcp-bridge.diagnosticsWorld` and the old key is moved there and
  removed the first time the page loads.
- **An empty Tarokka reveal text is a warning:** the Tarokka window shows "Write the text the players will read first." as a warning notification, no longer as an error, so it does not log a console error.
- **A player's asked initiative roll ends the change group first:** dnd5e's follow-up writes of the
  tracker roll are no longer filed under a guarded AI change made just before it in Recent Changes.
- **Lost/back link notices reach every GM:** when the Assistant GM's browser (the Pi) holds the bridge link, its "Lost the link" and "link is back" notices are now also shown in the other GMs' browsers. The link holder shares them through a hidden world setting after its own grace period (or at once when the link never opened); the other browsers keep the throttle and the "Show connection messages" setting, players see nothing, and a GM who joins during an outage sees the "lost" notice.
- **Foundry tells the GM when the AI Tool link drops:** the GM whose browser holds the link sees one
  plain warning after about ten seconds without it, and one note when it is back. Short blips and
  flapping stay silent, players never see it, and the old "Connected" text in the module settings hint
  is gone because it went stale. The existing "Show connection messages" setting turns the toasts off.
  (On the Pi the link is held by the Assistant GM's browser, so the toast shows there; the notice
  reaches the other GMs through the relay described above.)
- **Tarokka table, kept line:** a failed restore of the line you typed no longer reports a successful flip as failed. A kept line is dropped after about 2 seconds when its card never shows as flipped (an Undo), so a later reveal of the same card does not bring it back. A new flip clears the kept line of the same card and old or other-reading ones, not every one.
- **Link toasts:** when the AI Tool server could not be reached at start, the "link is back" toast now follows once the link opens. More tests for the toast timing and the wiring in the module.
- **The final Strahd module list:** the list, the module reference index and the all-modules kit profile now match Danni's picks: Monk's Player Settings, Health Estimate and Racooze Map Library are dropped; Item Piles (with its dnd5e companion), Find the Culprit, FXMaster, Polyglot and Monk's TokenBar are in.
- **Stage 25 (Pi modules) is safer to run:** a failed move while the old folders are put back is no longer reported as restored (the run stays marked unfinished until undo has worked), the zips are unpacked as the foundry user, the room for the zip copies is checked first, and undo on a Foundry with no world no longer waits two minutes. The stage 14 join read-back uses the run's own join line.
- **Settings status:** the connection status function no longer takes a hard-coded tool count (it was never shown).
- **Rules check starts on:** "AI Tool: Rules check" is now on by default in a fresh world (it only
  reads and changes nothing). A world that already stored "off" keeps it off; switch it on in Game
  Settings. `check-action` says "on by default". `use-item`, attack requests and token moves now carry its
  advice in a fresh world.
- **Tarokka ceremony polish:** the line you type for a flip is kept until the table shows it, so a write from a second GM window can no longer drop it; Place and Show start from the stored table instead of an older copy; the overlay ignores clicks while it fades and Escape closes it; a missing sound file falls back to the chime (Foundry resolves instead of failing, so the module now checks), and a client that has not been clicked yet stays silent instead of playing the sound late. The GM docs (English and Danish) now say the ceremony needs the table shown to the players, lasts about 11 seconds, and that the line appears on the players' table.
- **Tarokka flip as a ceremony:** when the GM flips a card on the Tarokka table, every screen dims, the card turns over slowly with a sound, and the GM's own line for the card (typed in the Flip box) fades in under it. The line stays under the card in the table window afterwards. The sound is a soft built-in chime, or a world audio file set in the module settings ("Tarokka card flip sound"). Reload, a new reading, an Undo and joining late never replay it, and reduced-motion browsers get a still reveal. The flip is the same guarded reveal as before (confirm dialog, undo in Changes); the line is only what the GM typed, no book text ships.
- **Token rings and link toasts, review follow-ups:** `plan-token-rings` now refuses a `scenes` list without `tokens: placed` (it used to plan every actor instead) and a placed-token plan from a module that is too old to know it; a token matched by both its own name and its actor's name counts both as found; the switch hint and the tool title mention placed tokens. After a Foundry canvas reload the new link no longer shows "link is back" on top of "AI Tool connected".

### Docs

- **Developer docs match the code again:** `DEPLOYMENT.md` no longer says to push a branch to `main` or names a retired fork remote. `ARCHITECTURE.md` lists the extra control methods, says what still runs on player clients, and corrects the feature switch defaults, request tool list, file names and package map. The Pi and runtime test plan notes name the right dashboard port and tools. Five skill and agent notes were corrected too.
- **The guides can no longer name a button that is not there:** `npm run docs:ui` (also in CI and `green`) reads every bold button, tab, panel or drawer name in `docs/gm`, its Danish twins and the smoke checklist, and fails when no dashboard or module string has it. Foundry's own buttons are listed with a reason in `scripts/docs-ui-exceptions.json`.
- **The test kit page counts for itself:** the scenario table (with sizes and tags), the scenario counts per size and the number of kit worlds in `docs/dev/TEST-KIT.md` are generated from `scripts/test-kit/scenarios/` (`npm run docs:kit`; CI fails on a stale table). The page listed 23 scenarios and said 24; the repo has 28, and the size table said "eighteen" for smoke and full where smoke has 23.
- **Foundry 14.370 on the test server:** the Pi setup and Plan B notes name the 14.370 Node.js zip, and the Pi setup notes say 14.370 needs Node 24.22.1 or newer (stage 2 with `NODE_VERSION=v24.22.2`) before stage 3.
- **Magic Initiate in the player guide:** the character guide (English and Danish) and the session 0 guide describe the new Select Spells window from Actor Studio `2.10.5-aitool.5` instead of the old compendium-browser workarounds (pick the "PHB 2024" copy, class filters, Enter in the search box). The window lists the spells of every class (seen on the Pi), so the guides tell players to pick from the feat's class list themselves. Valid once stage 13 has installed `.5` on the Pi.
- **Quest pages link to the checklists:** the three GM quest pages (first hour, before a session,
  prepare session 0) and their Danish twins now link to the steps on the checklist pages instead of
  copying them. `scripts/docs-quest-check.mjs`, part of `npm run docs:links`, fails when a quest
  page copies a run of nine words from its checklist or leaves a checklist section neither linked
  nor listed as skipped.
- **The control check is stricter:** `npm run docs:ui` now also reads `docs/player` and its Danish twins, reports each problem at the line of the name, fails when a docs folder, the smoke checklist or the dashboard sources go missing, and no longer counts comments, stories or quoted ids as labels. A bold name written as code (**`Undo`**) is read. `green --quick` runs `docs:ui` and `docs:kit` for dashboard, module and kit scenario changes too. `docs:kit` takes `--root` and has its own test.
- **Quest page check:** a heading with a code span gets the right anchor, problems carry the real file line, and headings, `:::` lines and table rows no longer join the paragraph around them.
- **README:** no longer says there is no undo (guarded writes can be undone) and no longer hard-codes tool counts; counts live in the generated tool docs.

### Pi

- **Backup restart wait and seven-book trim lows:** the nightly backup now waits up to about 120 seconds for Foundry to come back (it was about 90), accepts any world after the restart (a world switched by hand during the day no longer fails the night; only the setup screen does) and its error says "not active, not answering, or not back on a world". The Discord DM about stale backup copies names the cause before the remedy. The seven-book trim keeps a refused relock from hiding the step's own error, opens a linked dnd5e pack that was already hidden (the dry run says "WILL OPEN"), and lists copied SRD entries that link to dnd5e packs themselves. Rerun stages 6 and 22 on the Pi at the next sitting; rebuild and restart the Discord bot for the DM text.
- **Review lows of the module stage, the backup chain and the seven-book trim:** stage 25 no longer counts the bridge and content module zips in its disk check, says "NOT every old folder is back" after a failed UNDO, and moves folders with `mv -T`. Stage 6's restart wait now needs a world back in `/api/status`, not only the setup screen. Stage 16 reads clock offsets in several parts (`2min 5.300s`) and in microseconds. The snapshot pull marks a stale copy in `last-success.txt`, the Plan B check says when the module link is unknown, and the bot's stale-backup DM names both causes.
- **The GitHub runner gate sees players, not only a marked session:** on the Pi the runners now stay stopped
  while a non-GM player is connected (the play log's `user-join` without a later `user-leave`, a join
  younger than 14 hours), so an unmarked game night is covered too. The unknown-state ceiling is now 14 hours
  and still logged. Takes effect when stage 17 is run again on the Pi.
- **Stage 27, the recorder status endpoint:** a reviewed stage script (`27-bot-status.sh`) sets
  `FOUNDRY_AI_BOT_STATUS_PORT` in the bot's settings and `DASHBOARD_BOT_STATUS_URL` for the dashboard
  (a systemd drop-in), restarts both only when quiet, and checks the endpoint, so the Recorder dot works
  on the Pi. Dry run and undo included; see `docs/dev/PI-SETUP.md`.
- **The seven-book trim notices when it is undone (stage 22):** `MODE=check` is a read-only run of the trim that fails when the world no longer matches what the trim leaves (a dropped book back in `aitool-content`, `dnd5e.items` or `dnd5e.monsters` visible again; a kept entry linking into a GM-only pack is listed, not counted as drift), so a stage 11 push or a content module update cannot undo it unseen. A rerun after such a push now replaces the stale legacy copy of an entry that came back, re-pointed effects keep their description links, and the stage ignores a hangup (HUP) and a closed pipe, so a dropped ssh does not stop it halfway.
- **The seven-book tests run everywhere:** `scripts/pi/seven-books.test.mjs` is part of `npm run green` and has its own x64 CI step, not only the ARM64 job.

### MCP tools

- **Shorter tool descriptions in Play and Build:** the Play and Build sets send about 7% fewer
  characters to Claude (Play 41,194 to 39,716, Build 28,891 to 25,430). `dnd5e-add-feature` and
  `dnd5e-add-features-from-compendium` lose their repeated parameter lists and shouted headings;
  `get-party` and `plan-paper-sync` say they are not for player chat instead of "GM ONLY". No tool
  or parameter changed.
- **Previously on:** `get-prep-digest` opens with a short "Previously on", the GM summary of the
  newest recorded session that has one (`<FVTT_SESSIONS_DIR>/<session>-discord/notes/summary.en.md`,
  or the Danish one when only that is written). It never reads the player recap draft or a
  transcript. When no session has a summary yet, or the bridge cannot see the sessions folder, it
  says so in one line. The prompt `prep-next-session` starts with it. The Prep drawer does not show
  it yet.

### Tooling

- **Release check tightened in the merge gate:** the release-PR exception now looks version files up
  by own key only, compares the NSIS version lines with the version blanked (a changed registry path
  no longer passes), refuses a dropped `version` field, and a killed main copy of the gate also ends
  with a `refused because` line. The lane skill describes the risky notice as it now reads.
- **Merge gate refusals say why on the last line:** a refusal by `scripts/lane-merge.mjs` now ends
  with one `lane:merge: refused because ...` line that holds every reason (the last line, or the one
  before the `wait-ci ended:` verdict under `--wait-ci`), so a `tail` of the output never shows only
  the notices. The checks themselves and the exit codes are unchanged.
- **Risky notice says found or missing:** `risky (...): an Opus review is required` now ends with
  `Opus note for head <sha>: found (<note>)` or `missing`, so it no longer reads as a refusal on a
  PR that merges.
- **Review-note refusals name the rule:** when no note counts, the refusal says how the gate finds
  notes (`<N>-*review*.md` in a `Handoff/Reviews <date>/` folder, Opus by name or heading, a full
  40-character `Head reviewed:` sha above `## Verdict`) and lists files of the PR it skipped because
  "review" is not in the name.
- **Release PRs pass the changelog check:** a PR that only folds the changelog and bumps versions
  (as in `docs/dev/RELEASING.md`) no longer needs `--no-changelog`. The check is strict: every file
  must be `CHANGELOG.md`, a deleted fragment, or a version-only change in a place `version:sync`
  stamps.

### Module (module-plain-errors)

- **Error pop-ups in plain words:** when something fails in Foundry (opening a window, a roll button, the campaign progress toggles, the creature index build, starting the AI Tool) the GM now sees "Could not ...", a short reason and what to try, not a raw error string. The detail stays in the browser console.
- **One name for the creature index:** menus, pop-ups and the settings window all say "creature index" now.
- **No silent confirm windows:** the handouts and AI changes windows say so when Foundry cannot show their confirmation dialog, instead of doing nothing.
- **Manifest:** `module.json` has a plainer description and says the module needs the dnd5e system (version 6 or newer).
- **Dead settings code removed:** the unused `lastConnectionState`, `lastActivity` and `lastMCPServerNotification` settings, `resetToDefaults` and the empty `migrateSettings` are gone.

### Node 24 clean-ups (node24-pin-safe-check, arm-usage-catalog-step, dockerfile-node24)

- **The portable Node pin skips unsafe folders:** `npm run green` and the test-environment scripts only pick a
  portable Node 24 folder from 24.22 up; a folder holding only 24.15 is ignored and the green note says
  "no portable Node 24.22+ found".
- **ARM job:** the comment on its usage catalogue step says why the step stays.
- **Docker:** the LiveKit recorder image is `node:24-alpine`, and the Obsidian O4 design note says the floor is Node 24.

### Session notes

- **The notes pipeline tells the GM when it stops:** the automatic pass (`auto.ps1`) now posts one short line to the GM bot channel when the notes run is paused (usage limit, or Claude logged out), a session is skipped for missing recording consent, a transcription, notes run or publish to Foundry fails, or notes are published with raw-text scenes. Each event is posted once (a paused or failed step once per day); the line names the session folder only. New `announce.mjs gm-bot` kind; channel `DISCORD_GM_BOT_CHANNEL_ID`, else `GAMENIGHT_WATCH_CHANNEL_ID`.
- **Tell tests:** a failed transcription has its own test, the raw-scenes fixture is written by the real notes writer, and the README says a paused or failed step is told once per day.

### Reliability

- **The bridge log survives restarts and says when the link drops:** the Pi bridge now logs at info into `/var/lib/foundry-ai-tool/logs/mcp-server.log` (set by stage 5, `LOG_LEVEL` and `LOG_FILE_PATH`; `bridge.env` can override) instead of a private temp folder that vanished at every restart. The file log rotates (5 files of 5 MB). The link-down warning now comes after 30 seconds instead of 5 minutes, and link-up is a warning that carries the outage length. The module writes one console line when the bridge link goes up or down, even with debug logging off.

### Tooling (planner-wake-lows)

- **The planner wake watcher no longer fails silently:** a failed fetch or unreadable Backlog prints a stderr line, exit 4 says how many problems there were, a multi-line progress value prints the item id on every line, and exit codes are set without cutting the output.
- **Planner skill:** the agent-\* worktree warning, the "tell the user what merged" line and the `git checkout --detach` fallback are back, inside the word budget.

### Play log

- **The session log marks its gaps:** when the link to Foundry was down for more than 15 seconds, Foundry was reloaded (the module's event counter went back), or more events arrived between two reads than the module's buffer holds, the recording pumps write a visible `pump-gap` line into the session log in plain words ("Recording gap ... Foundry was reloaded, so some events may be missing"). Only the session events pump writes the link-down line; the play log pump writes the reload and buffer lines and counts the records it knows were lost. A reload only counts as a gap within three hours of that world's own newest record, so opening Foundry on a new night writes none. Gap lines never count as table activity: they open no play session in stats, the Obsidian export or the prep digest.
- **Pump health in the pre-flight:** `get-preflight` has a "Session and play log recording" line: last read, last error, since when nothing is being recorded, gaps and lost records since the backend started. Unknown before the first read, never a plain OK without one.

### Tests

- **The player pages are in the screenshot run:** `/player` (no personal link, with one, a handout
  meant for one player, a fight running) and `/me` get baselines at 1080 and 390 wide and an axe check
  at 1440.
- **Kit negative control:** `kit run --fake --stopped-bridge` builds in the fake, then takes the
  bridge's link to Foundry away (the dashboard answers as a real one does with no module linked:
  Foundry unreachable, tool calls refused, an empty player screen) and runs every scenario. A unit
  test fails if any scenario still passes or skips. It found ten scenarios that only drove Foundry's
  own page and passed with the bridge stopped (heroes-advancement, heroes-multiclass,
  heroes-features-use and -deep, monsters-matrix, origins-backgrounds, -feats and -species,
  spells-cast-all and -deep); each now starts with a bridge probe (`get-world-info` names the kit
  world). `bridge-health` also checks that the bridge reaches Foundry, not only that the control
  channel is up.
- **No fixed sleep in the me-route test:** it waits for the world to be loaded instead of 200 ms.

### Foundry setup (D-135)

- **Module toggles, review fixes:** the undo of a first switch-on from the Changes list is checked against the modules that need it, the dependency walk goes down for turning on and up for turning off (the target row is never cut by the 400 row cap), and a missing dependency row stops the plan instead of being skipped. The read and the apply both judge on or off from the module configuration first, a requirement on the game system is never taken for a module, and the chain below a module the world or system needs is marked as forced on.
- **One undo rule for roles:** undoing a role lowering always works, from the Changes list and from undo-change alike (a redo is still gated by the setup switch).
- **Clearer refusals:** two documents with one name list name and id, a Gamemaster or Assistant GM refusal says both, a module list that grows past the limit after the plan is named, and the server refuses a module or ownership read from an older module.
- **Role undo tested in both shapes:** undoing a role lowering with the setup switch off is covered from the Changes list and from undo-change.
- **Clearer cap refusal:** when a plan cannot read every module linked to the target, the refusal names the target and says to change it in Foundry itself.
- **Modules on or off:** `plan-foundry-setup` with area `module` lists installed modules (on or off, what each requires, what needs it) and plans turning one on or off for the world. Modules it requires switch on with it, modules that require it switch off with it, both named in the plan. After the apply or the undo every connected window reloads itself a few seconds later. The AI Tool module cannot be turned off.
- **Setup lows from the first part:** a setting that cannot be read or holds too much data is named in the plan error, a setting that grew past the size cap no longer blocks an undo, and a pack whose Assistant GM level is already below Owner can be changed and put back (the plan sets it to Owner, and the undo keeps it there).
- **Safer module toggles:** the modules a switch drags along are worked out again when the change is applied, so a module that went off or on since the plan is a conflict instead of a half-finished change. Modules the world or system needs stay on, incompatible ones stay off, and both are marked in the read and refused in the plan. A world with hundreds of modules plans fine (the target's whole dependency chain is read), and a module list too big to change is named. Two changes at once no longer cancel each other's reload, and a failed rollback still reloads the windows.
- **Safer user roles:** a role plan says the user is signed out and that None means no login. Two users with one name are refused (use the id); journal and scene ownership is read per user id. Redoing a role change needs the setup switch on, the Table user's flag cannot be removed to lift its Player cap, and no guarded write can delete a person's login. The user list honours its row cap.
- **Wording:** the setup switch hint, the Admin set text and the `target` text now name modules, user roles and journal and scene ownership.
- **User roles:** `plan-foundry-setup` with area `user` lists users (role, the actors each owns; never a password) and plans a role change between None, Player, Trusted Player and Assistant GM, through plan, confirm and undo. A Gamemaster is never made or changed, nor is the user the bridge runs as; permissions and passwords stay out of reach.
- **Journal and scene ownership:** area `ownership` reads and plans who may see or open a world journal or scene (`journal:<name>`, `scene:<name>`, default level and per-user levels). Actors still use `plan-ownership-change`.

### Session log and play log

- **Reconnect and pre-flight wording:** "not recording" clears the moment the link is back even when the world-id fetch is the first call to fail (the outage is still marked on the next good read); the pre-flight recording line puts the date in front of a time that is not today.

### Testing

- **Real-character combat flows in the test kit:** a new kit scenario, `real-character-flows`, runs
  six combat flows against the kit's real heroes and player user: the assigned character beside a
  second owned actor, a poisoned roll with Automated Conditions, a timed condition undone after
  turns, a drop to 0 HP and its undo, a fight on a scene the GM is not viewing, and a `use-item`
  write on a client with no canvas. Five of the six fail on the code from before their fixes.

### Test environment

- **Test worlds launch again after a Foundry point update:** Foundry refuses to auto-launch a world
  whose verified build is older than the running Foundry ("requested World ... is not available to
  auto-launch"); `coreVersion` does not matter. `start.ps1 -World <id>` (so `kit:run`) now brings
  the world's `compatibility.verified` and `coreVersion` up to the app's build before it starts
  Foundry, on all three servers, and keeps a `world.json.bak-verified` copy.

### Module (I-093)

- **Round tokens with a ring:** the new admin tool `plan-token-rings` plans turning Foundry's dynamic token ring on (or off again) for the characters and NPCs of the world, so their tokens are round instead of a bare square picture. dnd5e then flashes the ring when a token takes damage and marks whose turn it is. One plan covers up to 150 actors (or tokens); the answer says how many are left, and asking again picks up there. It is a normal plan: you confirm it, it shows in Recent Changes and Undo puts every actor back. By default only the actors' default tokens change; with `tokens: placed` the tokens already on scenes are planned instead (each its own ring setting, linked or not; try it on a copy first). The switch "AI Tool: Token rings (writes)" ships off; turn it on in the module settings before asking.

### Token rings for placed tokens (I-093)

- **Rings on tokens already on the scenes:** `plan-token-rings` takes `tokens: "placed"` (and an
  optional `scenes` list). The plan turns the dynamic ring on, or off, on each token already placed
  on the scenes, linked or unlinked, as one guarded change you confirm and can undo.
- **Names that match nothing are reported:** both plans now list requested names that matched
  nothing (`unmatched`) and say so in the summary.

### Tooling (review lows of #731, #744, #756, #784)

- **Weekly usage report:** the lane line changes at the merge time of the lines PR, not at midnight; the
  lane columns read "reached line" and "peak after line"; a session's first response is not counted as
  confirmed (stricter than the context hook, which counts a single response).
- **Release gate:** the version fields in `package-lock.json` are compared by package key, so a version that
  moves between entries is refused.
- **Lane skill and hook tests:** the skill says a lane must be started in its worktree; the context hook
  tests lost the unused offset and regained a case for a non-writing command above the out line.
- **Preflight:** the connector line prints the bridge's current version.

### Tooling (typescript-7, step 1)

- **TypeScript 6.0 in every workspace:** all packages move from 5.9 to 6.0.3. The root and ESLint tsconfigs
  drop the deprecated `baseUrl` (TS 7 removes it), `shared` and the ESLint project name their `@types`
  explicitly (TS 6 no longer loads them on its own), and the module's unused `@gnuminator/shared` path
  alias is gone. No runtime change.

### Tooling (typescript-7)

- **Typecheck and builds use the TypeScript 7 compiler:** every workspace runs `tsc` 7.0.2 through the
  `typescript7` npm alias (`scripts/tsc7.mjs`); the whole-repo `npm run typecheck` drops from about 13 s to
  about 4.5 s. typescript-eslint and the other tools stay on the `typescript` 6.0 package.

## v0.25.0 (released 2026-11-04): the Attack button, initiative from Start combat, an automatic Party, handout notices in chat, Foundry setup tools, the AI commentary backend removed, clearer error messages, Pi stage scripts

**Unchanged:** the module id, the socket channel, the `foundry-mcp-bridge.*` method prefix, the settings namespace and the WebSocket port 31415. **Added:** the Admin tool `plan-foundry-setup`; options or fields on `use-item`, `search-character-items` and `get-available-conditions` (`rollAttack`, a token id as attacker, the rules page uuid); the bridge methods `foundry-mcp-bridge.postHandoutNotice` (write), `foundry-mcp-bridge.uploadPlayerPortrait` (write) and `foundry-mcp-bridge.getSetupInfo` (read); the control calls `hello` (the wrapper sends its version), `wrapper_status`, `link_status` and `player_portrait` (an older wrapper sends no hello and still works); and the module settings "AI Tool: Add player characters to the party", "AI Tool: Foundry setup (writes)" and "AI Tool: Player portraits (writes)". **Removed:** the dashboard's AI commentary backend: `POST /api/ask`, `POST /api/post-chat`, the `/api/control` AI actions and the AI fields in `/api/health`. No tool or bridge method was removed. Update the module and the bridge together: a v0.25.0 bridge with an older module posts no handout notice in chat, `plan-foundry-setup` fails and the portrait upload fails. The Orange Pi builds the newest release tag, not `main` (D-126).

### Fixes

- **Ambiguous actor names are refused:** a tool given a short name that fits several characters
  ("Aria" for Aria Stormwind and Aria Brightwood) now answers with the candidates and their ids
  instead of acting on the first one. This covers use-item, add-feature, level-up, the roll tools
  and the other tools that take an actor name. An exact name or an id still works, and a name that
  fits only one character still resolves. Roll requests refuse several partial player or
  character names the same way.
- **Session marker screenshots stop flickering:** the "Starts the session" and "Ends the session"
  stories repaint the toast stack once and pause the toast timers before the shot. The first
  toast's bottom edge sits on a fraction of a pixel and Chromium put it on either of two rows from
  run to run, however long the story waited.
- **Clearer error messages for Claude:** one shared helper now words the errors the tools send back. A feature that is switched off says so, names the setting and tells Claude to stop and ask the GM instead of working around it. "Not found" errors name the tool that lists what exists, the connector's "not connected" error says to tell the GM and not retry, an expired plan says to check Recent Changes and then list plans, and an unknown tool says to check the name or restart the bridge. The "Received args" dump is gone from compendium validation errors.
- **Plan B restore installs Foundry on a fresh root:** Windows `tar.exe` cannot create the
  `node_modules/.bin` links in the Foundry zip and exited 1, so `restore.ps1` threw before it wrote
  its state. It now tolerates complaints that name a `.bin` path (the app never uses them on
  Windows), warns how many it skipped, and still fails on any other unpack error.
- **Recent Changes folds a dragged token's moves again (test 3):** a Foundry 14 drag turns the token to face where it goes, so each move also carried a rotation and was worded as a change of rotation, not "moved". Those four drags now fold into one row, "Wolf 1 moved 4 times".
- **Timed conditions after a reload:** the rounds left and "ended" on a condition chip are worked out
  from the effect's stored start round against the running combat, so a GM reload no longer turns
  "ended" into a plain chip, and an overdue effect reads "ended", never "1 round". The During combat
  strip now shows the same chip text as the Live strip. The player view still shows only the
  condition names Foundry reports, with no timers.
- **Undo of a timed condition after a turn:** the undo conflict check for a condition added by the AI
  (and a planned removal of any condition) ignores what Foundry rewrites by itself as turns pass; a real edit to the effect still refuses
  the undo. A refused undo shows one plain line and the strip stops offering it. A condition ends at the turn of whoever was acting when it was put on (not its holder), and one put on in a fight that has since ended is no longer counted against the new fight, the way Foundry counts them.
- **A world switch no longer shows the old world:** when the open world changes, the dashboard
  forgets the old world's events, module errors and fight (the `/player` page and the GM screen
  both start clean), and the Foundry module drops the previous world's errors from its browser
  storage when the new world loads.
- **Old Claude Desktop connectors are noticed:** the connector (wrapper) now tells the bridge which
  version it is. `get-preflight` and the dashboard Pre-flight list show a warning when a connector is
  older than the bridge or too old to say, with the fix (run the installer again).
- **A tool the connector does not know is no longer hidden:** a tool in no tool set is listed by the
  connector that serves Core, so a wrapper behind the bridge can no longer drop new tools.
- **A failed tool list is an error:** when the bridge returns no tools, Claude gets an error instead
  of an empty list.

- **Lanes get their own context lines in desktop-app worktrees:** the context hooks now count a session as a lane when its project dir is under `.claude/worktrees/` or its transcript sits in a worktree project folder (both fixed at session start), so a lane no longer gets the planner's 200k and 250k lines by mistake. A planner that `cd`s into a worktree stays a planner.

- **Undo wording for the AI:** the server instructions now say which kinds the change journal covers (actors, items, effects, tokens, scenes, combat, journals), that music and folders are not recorded (so the journal cannot undo them), which switches the journal undo needs, and that records are kept 7 days.
- **Roll asks:** the module saves each roll card's button one write at a time, so asks that arrive together (Ask the party) no longer drop each other's buttons. Start combat stops asking after the first timeout or lost channel and says who was not asked.
- **Help panel:** the Danish page falls back to English only when it is missing (404); the build warns when a Danish page's headings differ from the English page.
- **Live window:** the "why is this empty" panel is filled in the next frame so screen readers announce it. The new `fmb-live-hello` message (the module says hello to the GM page, which answers with its address) is covered by the e2e stand-in.
- **Dashboard wording:** "Pick from list list" in comments and test titles reads "picker list"; the demo helper comment names the real button "Plan and confirm".

### Module

- **Automatic party:** Foundry now keeps a dnd5e primary party by itself. The active GM's client makes a Group actor "Party" when there is none and adds every character a player owns, both at world load and as new characters are made or get a player owner. NPCs and actors no player owns stay out, nobody is added twice, and each batch of additions shows in Recent Changes with Undo (Undo takes back the newest batch; to take out an older character, remove it on the party sheet and it stays out). A deleted party is made again the next time a character is added or the world loads, and a character you took out stays out of that party, also after you switch the primary party and back. The setting "AI Tool: Add player characters to the party" (default on) turns it off. "Ask the party" no longer needs a party made by hand. The GM guide's party step is replaced by one line.
- **`use-item` can roll the attack:** a new `rollAttack` option makes the item's card with no dialog and rolls its first attack against the targets. An item with no attack stops with "has no attack to roll" before anything is used.
- **A token id works as the attacker:** `use-item` and `search-character-items` accept the id of a token on the scene, so an unlinked NPC token is found by its own actor even when several tokens share a name.
- **GM page map picks no longer need the Live window address:** the module finds the GM page from
  the page that frames Foundry, so picks and "connected" work with the setting empty.
- **Roll request card in words:** the card reads "Roll for Mara: Perception, DC 12", ability and skill names come from dnd5e ("Dexterity", not "DEX" or "PRC"), and the card takes Foundry's own colours instead of fixed ones, so it follows the theme.
- **Condition rule pages:** `get-available-conditions` also returns the uuid of dnd5e's own rules
  page for each condition that has one (no rules text is copied).
- **A revealed handout now shows in Foundry chat (test 3):** revealing a handout (the dashboard Handouts panel, the module's Handouts window or Claude's `plan-page-reveal`) also whispers a short message to the players it was revealed to. It names the handout and opens the page when clicked; it holds no handout text. The player page's New mark is unchanged. Foundry alone is now enough to notice a reveal. Undo takes back the reveal, not the message.
- **Asked initiative fills the tracker:** a public roll request for initiative (without an added
  modifier) rolls the character's combatant in the running fight, with Foundry's own initiative
  card, instead of a loose d20. It never overwrites an initiative that is already there, and a
  card made before the fight began (an earlier fight, or asked for before Start combat) keeps the
  plain d20.
- **A selected token looks different from the turn marker (test 3):** Foundry draws the combat turn marker and the selection border in nearly the same orange, and Monk's Combat Details selects the turn holder on its turn, so a selected token and the token whose turn it is looked alike. The selection border is now white (with Foundry's black outline); the turn marker keeps its look. The same colour also marks selected lights, tiles, drawings, notes and regions, and a player's own token on hover. Nothing about which token is selected changed.

### Tooling

- **The Docker template moves to Node 24 to match the Pi:** `deploy/Dockerfile` uses
  `node:24.22.2-slim` (pinned by digest) in both stages. It is pinned to 24.22.2 because 24.15.0
  crashed the dashboard tests on Windows (17 of 30 runs); 24.22.2 and 22.22.2 passed 30 of 30.
- **Dashboard browser tests use 4 workers in CI:** the runner has 4 vCPUs and Playwright used 2.
  The x64 job should finish closer to the ARM job.
- **The wiki build gets a Node that Astro accepts:** the wiki workflow asks for Node 22.23.4
  exactly. A bare "22" gave some runners 22.23.3, which Astro refuses, so the wiki check went red on
  some days and green on others. A test keeps the pin at or above the wiki's own Node floor.
- **`green --quick` lints what you changed:** ESLint on the changed TypeScript files, markdownlint
  on the changed Markdown, and the link and Danish twin check when any Markdown changed. A change to
  the ESLint, Prettier or markdownlint config, the ESLint tsconfig or the lockfile lints everything.
  Lint errors in the files you changed now show up before the push, not first on CI.
- **Every test file runs:** seven test files that no workflow ran (`scripts/dev` usage reports,
  `scripts/wiki/da`, the dnd-helper build and the livekit recorder) now run in CI and in
  `npm run green`, and a new step (`scripts/test-coverage-check.mjs`) fails when a test file is
  reached by no workflow command or known runner.
- **Node 24 is the floor:** the installer ships Node 24, the release workflow, the `engines`
  fields, `@types/node` and the bundle target move to 24, and the Node 22 CI job is gone. The one
  full x64 job is now `build-test (Node 24)` and also runs the bundle budget, the browser tests and
  the zip upload. The ARM job skips the typecheck, lint, em-dash and docs checks that the x64 job
  already runs, which saves about a minute and a half.
- **Stage 11 container test covers a push-back with a `pi-modules:` line:** the push-back scenarios
  now add their lines to the bundle's manifest instead of overwriting it, and a new scenario
  checks that a Plan B push-back still reports "modules already on the Pi" and leaves the Pi's
  own module copy untouched.

### Dashboard

- **Attack from the combat strip:** a new Attack button opens a small form: who attacks (the combatant whose turn it is to start with), which weapon, and who is hit (another combatant, or the tokens you have targeted in Foundry, read when you press the button). One click rolls the attack against the target and the roll shows in the feed. If nothing is targeted in Foundry, the form says so and sends nothing. Spell attacks (cantrips) are not listed yet.
- **During cards open together:** opening Handouts, Party, Live Feed or Recent Changes no longer
  folds the other side cards. Each card keeps its own height and scrolls inside itself.
- **Recent Changes has three tabs:** **Tool** (everything done through the AI Tool, with Undo; the
  old AI tab), **Game** (what players and the GM changed directly in Foundry) and **Everything**
  (both; the old Everyone tab). Each tab has a tooltip saying what it lists, the person filter says
  **Tool** instead of AI, and the small Obsidian links in the rows and next to Start session now
  say "Obsidian" and have a tooltip.
- **The dashboard remembers your last choice (this browser):** the Recent Changes tab and person
  filter (and the Live screen's AI only box), which During cards are folded or open, the
  Before/During/After tab you picked (until the session starts or ends), the Party group and the
  Who-would-notice DC. A blocked or stale store falls back to the defaults. The During layout is
  still a world setting saved on the server, so it cannot be changed while no Foundry client is
  connected.
- **Turn-order cards are the same size in every During layout:** Auto's wider cards and type size
  now apply in Cards and Simple/Full too, and the row wraps in all of them.
- **The AI commentary backend is deleted:** `src/ai/` (the Anthropic client, the commentary and error-commentary engines, the prompts), `POST /api/ask`, `POST /api/post-chat`, the `/api/control` actions for pause, tone, model and comment-on-errors, the `@anthropic-ai/sdk` dependency and the `ANTHROPIC_*`, `COGM_TONE` and `*COMMENT*` settings are gone. Nothing in the dashboard can call the paid API now, even with a key on the host. `/api/health` and the settings stream no longer carry `aiEnabled`, `paused`, `tone`, `model` or `commentOnErrors`. Old-page-only rules for comment cards, the ask bar and the Features cards are removed from the stylesheets. The Pi load check no longer loads the deleted AI client module.
- **Buttons say what they do:** no dashboard button ends in "…" any more. Tarokka "Link…" and "Reveal…" are now "Add a link" and "Reveal to players", "Plan reveal…" is "Plan reveal", "Choose the cards…" is "Choose the cards", the tool runner's "Pick…" is "Pick from list", and a write tool's "Run…" is "Plan and confirm" (read tools keep "Run"). The GM guides (English and Danish) use the new names.
- **Help panel in Danish:** when the browser language is Danish, the help panel shows the Danish guide (docs/da/gm) and its "Open this page on the wiki" link goes to the Danish wiki page; a Foundry basics page stays English. Links inside the Danish guides stay in Danish, and a help button still scrolls to the right heading. `localStorage['cogm.help.lang']` set to `da` or `en` overrides the browser.
- **Busy buttons say which one is busy:** the session button names the action that is running even when another button started it, "Ask roll" says "Asking..." only on the button you pressed, Next turn, End combat and Undo in the live strip say what they are doing (End combat and Undo only once you have confirmed), and the Undo button on a change toast stays up and says "Working..." until the undo is done. A test checks that a busy button drops a click and the Enter key.
- **Fewer surprises:** "Create quest journal done" now names the journal, and a control that needs a live play switch is disabled with "Can't read the live play switches" when the switches cannot be read, instead of looking on.
- **Live screen B hardening:** the strip page now drops a pick message whose origin is not the page that frames it (when the browser names that origin), the plain dashboard page says only the dashboard itself may frame it, and a refused click on the strip page sends the focus to the strip's own Turn on button. A test covers how the Foundry Live window remembers whether it was open.
- **Live strip, whose turn it is:** the header names the creature ("Round 3 · Wolf 2's turn"), the
  current card has a solid ring and a Turn badge, a picked card shows a check mark, and a
  single-row strip scrolls the current card into view when the turn changes.
- **Live strip, take a condition off:** a condition chip on a creature card is a button that removes
  that condition through the guarded path (plan, apply, Undo). An ended timed chip shows an x and
  says it takes the condition off.
- **Live strip, no waiting for the poll:** after a strip button's write the strip reads the fight at once, and
  the cards a condition write is on show that it is working until Foundry answers.
- **Live strip, narrow places:** under about 500 px (the Live window, the GM page strip pane,
  `/?strip=1`) each creature is one line, dead creatures fold to a slim line and the pick, damage,
  condition and roll bar stays pinned at the bottom.
- **GM page, a squeezed Foundry:** when the window is narrowed so Foundry gets under 1024 px, the
  page says so and offers Foundry alone plus the strip window.
- **One Live views menu:** the dashboard header has a **Live views** button that lists Live screen, GM page (`/gm`) and the Live window in Foundry, each with a short note on when to use it, and a note when the dashboard does not know Foundry's address. It replaces the lone "Live screen" link. The GM page and Live window rows show for the GM only. New guide "The live views" (English and Danish), including: join once, so close the normal Foundry tab first.
- **Live window and GM page say why they are empty:** when the strip does not answer inside
  Foundry, the Live window now lists the address it tried and the usual fixes, with a Try again
  button, instead of a blank frame. Pre-flight warns when `DASHBOARD_FOUNDRY_URL` is not set. The
  GM page banner sits in its own row above the panes, not over Foundry.
- **Plain wording:** the header switch to the live view now reads "Live screen" (was "Try the new live screen"), and the browser tab is titled "Foundry AI Tool". The developer docs no longer describe the dashboard against the retired page.
- **Roll box in the Live Feed:** a roll in the feed now shows who rolled and what, with the total in a box on the same line, Hit or Miss against an AC and Pass or Fail against a DC, and on advantage or disadvantage both d20s (the one that counts in bold, the other struck through). The full breakdown stays below in small type.
- **Conditions in the During view:** a **Conditions** button on the During bar (live play on) opens a
  small panel: tick tokens on the scene, pick a condition, **Add** or **Remove**. It works in a
  fight and out of one, goes through the same plan-and-apply path as Damage / Heal (it applies at once, with Undo),
  and no longer needs Advanced, Tools. Each condition shows a **rules** link on hover or focus that
  opens dnd5e's own rules page for it in Foundry.
- **The tool version in the header:** the co-GM dashboard header now shows the running tool version
  (for example `v0.24.0`) next to the subtitle, without opening Advanced, Versions. It is written
  into the page when it is built, so it needs no request.
- **Start combat asks the players to roll initiative:** the Start combat picker has a ticked
  "Ask the player characters to roll initiative" box. Each ticked player character gets a public
  roll request, and when they roll it, the result fills their place in Foundry's tracker (the GM no
  longer goes to Foundry for it). NPCs are still rolled by the dashboard where that is on.
- **The turn is named in the strip:** the combatant whose turn it is shows an "Up now" label, not
  only a glow.
- **Set initiative says the turn stays:** the tool and its answer now say that changing an
  initiative reorders the fight but does not move the turn.

- **Upload my portrait:** on the player page a player with their private link can put their own
  PNG, JPG or WebP picture (at most 5 MB) on a character they own, as the portrait and, if they
  tick it, the token. The type is read from the file's bytes; the picture is stored only in the
  player's own folder under `assets/players/`, with a name the module makes, and Foundry's file
  browser stays closed. The change shows in Changes with an Undo (the old picture comes back).
  New switch "AI Tool: Player portraits (writes)", on by default. Player guide step 12 (en, da).

- **Errors in plain words:** a toast, empty state or tooltip no longer shows a tool name, an HTTP
  code, a stack trace or a setting name. Notes written for Claude (such as "Tell the GM and stop
  here") are left out, and a failed call with no message of its own gets a short sentence.
- **Real error messages, and a lost login:** a refusal from the session notes now shows its own
  message instead of "HTTP 409". The strip page, the GM page and Live window B show the
  "this GM link is not accepted" notice when the dashboard treats the browser as a player, and a
  sign-in page standing in for the dashboard reads as "open your GM link again".

### Discord

- **#changelog and #pr-log:** two read-only channels on the game server. Every merge through the
  gate posts one line ("#number title" with a link) to #pr-log, silently (Discord's no-notification
  flag); a release gets short Danish lines in #changelog from the release steps, and a Pi stage 5 build
  of a new release tag posts "Serveren kører nu vX.Y.Z." (normal posts, rare). No post mentions anyone,
  and a post that fails only prints a warning (it never fails a merge or a deploy). Settings: `DISCORD_CHANGELOG_CHANNEL_ID` and
  `DISCORD_PRLOG_CHANNEL_ID` in `discord-bot.env`; the sender is
  `packages/discord-bot/announce/announce.mjs`.

### Docs

- **GM guides checked against the live Foundry client:** the Actor Studio settings, User Permissions
  and Game Settings labels in `docs/gm` were clicked through on a test server. Fixes, in English and
  Danish: the progression window's heading is **Level Up Options**; the compendium sources window
  starts with **Show Selected Only** off; the themed dice are picked per person under **3D Dice
  Settings**, **Appearance**, **Theme** (Dice So Nice has no table-wide default and no Basic row in
  **Configure Dice Roles**).
- **Make-a-character guide, English and Danish:** the Level Up button is described as it looks on Foundry 14 (a small button with the blue Actor Studio logo in a thin gold frame, beside the level badge), and the Languages and Weapon Mastery choice steps now say what to pick and when Next is safe. Found on test 3.
- **Wiki: player side and GM side:** the wiki home asks "player or GM?". The player side shows only
  the player guides plus the Foundry basics a player needs (screen tour, joining, chat and dice,
  tokens, combat, measuring, glossary); the GM side has every GM guide and all Foundry basics, and
  every GM page starts with a "For the GM" label. All existing page URLs keep working.
- **Danish GM and player guides:** every page in `docs/gm` and `docs/player` has a Danish twin in
  `docs/da`, and the wiki has a Danish language switch (`/da/`). Game terms and Foundry labels stay
  English. The Foundry basics are English only; a Danish page that links to one opens it under
  `/da/` with a note that it is not translated.
- **Danish twins stay current:** each twin records a hash of its English page; `npm run docs:links`
  (CI) fails when a guide has no twin, when a twin is older than its source or when it holds an em
  dash. `node scripts/wiki/da.mjs stamp <page>` records the hash after the change is translated.
  Format and word list: `docs/da/README.md`.
- **Session 0 guide: check the Party:** the GM page now says to check that each finished character
  is in the Party (they join by themselves; drag one in if the setting is off), so roll requests work
  outside combat, and how following NPCs join (dragged in, token set to friendly). Danish page too.

### Admin tools (D-135)

- **Foundry setup, part 1: settings and compendium packs:** the new `plan-foundry-setup` tool (Admin set) reads and plans changes to any world or client setting by `namespace.key` and to a compendium pack's configuration (who may open it per role, locked, folder). It goes through plan, confirm and undo like every AI write; undo puts the old value back, and a setting someone else changed in between is a conflict. Settings that look like secrets (by name or by what they hold: keys, tokens, passwords, webhooks) are shown as hidden and never planned, hidden bookkeeping settings are not planned either, and the AI Tool's own switches, the role permission table and the module list cannot be changed this way. A pack's Assistant GM role always stays Owner (the bridge reads every pack through it). A new value is checked against the setting's own rules before anything is confirmed. A new switch, "AI Tool: Foundry setup (writes)", is off by default. The Admin set budget grows from 8,000 to 10,500 characters for the three setup parts.

### Docs (gm-docs)

- **GM guides fixed:** the Cloudflare Access page names the real token header, query and cookie
  (`x-cogm-token`, `?token=`, `cogm_token`); Start session is described as turning on GM Actions and
  five switches; the "GM Actions switch" in the README is now Start session; GM windows are said to be
  on by default; the GM windows buttons list now has Tarokka table and Live; the Session notes journal
  is described as a folder plus a dated journal; `search-compendium` is in core; the unreadable-journal
  fix lists the copy and move options.
- **One way in and a glossary:** the GM README gives one reading order, and the glossary is its own
  page (English and Danish), with a line on The Veil.
- **Recording consent:** the player guide splits yes, training and no into their own paragraphs.
- **Danish word list:** roll, damage, healing, combat, turn, round and monster stay English in the
  Danish guides; the missing wiki index paragraph is back.
- **dnd-helper pages** use `search-rules` and `get-level-up-options` instead of calling them planned.

### Process

- **Lanes get a later context line:** the context hooks plan the handover at 250k and stop new work at 300k for a session whose folder is under `.claude/worktrees/`; the planner and other sessions keep 200k and 250k.
- **Lane and planner skills trimmed:** the rules the user retired on 2026-11-03 are gone (pace-based low mode, the Planner message and CLOSED rename, Haiku routing and advisor counting as measured rules, review-runner text, double Opus passes, fix rounds for review lows, the old session and token targets); the lane skill is under 2,000 words and the planner skill under 1,500.
- **Context hook lines are fixed at 200k and 250k:** `context-thresholds.json` and the low-mode switch are removed.
- **Weekly usage report shows lane handovers:** `npm run usage:week` adds a Lanes line with the lane sessions, how many handed over (at 200k, at 250k from 2026-11-04), handovers per merged PR and the context they stopped at.

- **Planner wake watcher:** `node scripts/planner-wake.mjs` exits when a `- progress:` line in the vault Backlog changes, so the planner wakes on a lane's "ready to merge" instead of a fixed timer; after an hour of idleness it prints a brief for a fresh planner.

### Pi

- **Deployed-state check:** `deploy/pi/deployed-state.ps1` runs a read-only check on the Pi and prints what is
  wrong: a stopped or crash-looping service, a missing `DASHBOARD_FOUNDRY_URL` (and other env names, never their
  values), a missing libicu, and whether the deployed build is the newest release (and how many commits main is past
  it). It also reads container health and restart counts for the coming Docker stack.
- **The Pi stack in containers (ready to rehearse, not switched on):** `deploy/pi/` has a Docker Compose file for Foundry,
  the bridge, the co-GM dashboard and the Assistant GM, each with a health check and `restart: unless-stopped`, so
  Foundry comes back after a clean exit. Stage 23 installs Docker and builds the images, stage 24 starts and stops
  the stack for a rehearsal on other ports (its own compose project) and rolls back to the units in one command. The
  switch itself (`MODE=cutover`) is refused until the nightly backup and the other stages know the stack. Nothing
  changes on the Pi until a stage is run with the user's OK.
- **Assistant GM link check:** the bridge answers a new `link_status` control call with whether the Foundry module's
  socket is connected. In the container the Assistant GM, when it is the module's bridge user, restarts its browser
  when the bridge listens but has had no module socket for 2 minutes (at most 3 times in 6 hours), and the container
  health check shows the same state.
- **Stage 25 installs the pinned Foundry modules on the Pi:** `scripts/pi/remote/25-modules.sh` reads the module
  archive's `pinned.json` on the Pi, checks every zip (sha256, entry names, the id and version inside) before it changes
  anything, and shows a dry run by default. A real run (`APPLY=1`, snapshot and nobody online first) moves each old
  folder aside, puts the pinned version in, restarts Foundry and reads the result back; a failure puts the old folders
  back, and `UNDO=1` does the same later. It installs modules only and does not switch them on in the world. The plan in
  `docs/dev/MODULE-REHEARSAL.md` is updated to match, and a container test runs the scenarios on ARM64 in CI.
- **One command switches the world the Pi runs:** `scripts/pi/switch-world.ps1 -World curse-of-strahd|frostmaiden-training|strahd-kit` (stage script `scripts/pi/remote/switch-world.sh`) sets the launch world in `options.json`, restarts Foundry and the Assistant GM browser, waits for "joined world", and prints the world before and after. It refuses while people are online or a recording runs (`-Force` overrides), during a system trial (except strahd-kit in the trial phase) and during a kit session, needs a snapshot from today like every stage, puts the old world back if the new one does not start, and never edits world data. `-DryRun` shows the plan. The Pi run is not done yet: it needs the user's OK first.
- **The seven-book trim is a reviewed stage (stage 22):** `seven-books-trim.js` moves every entry from a book other than PHB 2024, DMG 2024, CoS, CoSCO, TCoE, XGtE and MotM into the GM-only pack `world.legacy-other-books` (same ids, entries that kept ones link to stay), copies the SRD items and creatures that kept entries link to into two player-visible world packs and re-points the links, and hides the dnd5e Item and Actor packs from Player and Trusted. A second run changes nothing. `seven-books-delete-legacy.js` deletes the legacy pack only with `MODE=delete`, `APPLY=1` and the user's OK. Stage 13 now sets Actor Studio's sources the way the trim leaves them (Player's Handbook plus `aitool-content` per kind, no dnd5e pack). `ddb-source-filter.js` limits DDB-Importer on the PC to the kept books plus the Monster Manual.
- **Actor Studio fork `2.10.5-aitool.5` pinned in stage 13:** `13-player-creation.sh` now installs the fork release `2.10.5-aitool.5` (checked against its `module.zip` sha256), which adds a spell picker for feats that grant spells such as Magic Initiate. Nothing changes on the Pi until the stage is run with the user's OK after a `dietpi-backup` snapshot.
- **Actor Studio offers the standard array and point buy:** stage 13 now also sets Actor Studio's ability score methods, `allowStandardArray` and `allowPointBuy` on, `allowManualInput` and `allowRolling` off, and reads them back after a reload like the other values. A player who opened the builder saw only manual entry; this is the fix, once stage 13 (or the GM, in Configure Settings) has set it in the world. `docs/player/make-a-character.md` names the two methods. The Pi run is not done yet.

- **Stage 26, the Pi's Discord bot moves to the game server:** one stage script sets the server and the #session-notes, #gm-bot and #changelog channels in the bot's settings, so `/record` and the session-over post work on "D&D GUTTERNE". It has a dry run, a check and an undo, needs a snapshot from today and refuses while players are online or a recording runs.

### Polish

- **Player pages:** `/player` and `/me` use plain sentences for connection states ("Foundry is offline. Wait a moment."), no "bridge" or system names, a real "Not you? Change" button, dismissible alerts as buttons, and one fixed "Could not roll. Ask your GM." for server-side roll failures. The page always shows which name it thinks you are, and the footer says that handouts meant for one player show only under that name.
- **Module:** the connection notices read "AI Tool connected" and "Cannot reach the AI Tool server. Is it started?" with the guide link. Every visible setting starts with "AI Tool:", hints are one sentence, developer settings (actor limit, chat buffer, rules packs, check interval) leave the settings list, and hints say "Changes" instead of "Recent Changes".
- **Discord bot:** the public `/record stop` reply gives tracks and minutes only; paths, packet counts and raw errors go to the log, and failures say what to do next.

### Obsidian (player vault sync, D-134)

- **The player vault reaches the players who want it:** a new Pi stage, `21-player-vault.sh`, switches on the dashboard's player
  vaults on the Pi and shares each player's folder with that player's own devices over Syncthing, Send Only on the Pi, so nothing
  a player changes reaches the Pi. A player who does not ask installs nothing. One device belongs to one player and never to the GM
  vault. It reports, adds, removes and switches everything off; changes need a snapshot and the user's OK. Tested with three real
  Syncthings in the ARM64 container.
- **Player guide:** `docs/player/obsidian.md` (English and Danish) covers installing Obsidian and Syncthing, accepting the share,
  what is in the vault and how to stop.

### Changed

- **The old dashboard page is gone:** the dashboard at `/` is the only one. The "Old dashboard" button, the note under the header, the "Not on this page yet" Features card and the link in the live screen's More menu are removed. `/legacy/` now sends you to `/` (a saved link with `?token=` keeps it); none of the old page's files are served any more. The page's code (`index.html`, `app.js`, the Features cards and panel help-link data) is deleted from `packages/cogm-dashboard/public/`; the stylesheets, `/player`, `/me` and `/open` stay. AI commentary (the comment stream, Ask, Pause, Tone, Model) left with the old page: the server no longer builds the commentary engines, so an `ANTHROPIC_API_KEY` on the host causes no paid calls from the dashboard. Without a React build, `/` now answers 503 "the dashboard is not built" instead of showing the old page.

### MCP tools

- **Honest write story for Claude:** the server instructions no longer say every write goes through plan, confirm and undo. They say that plan tools only prepare a change, that apply-planned-change makes it and undo-change takes it back, and that a tool marked "Direct write." acts at once with no plan (its document changes are in the change journal and can be taken back with plan-undo-changes; chat and rolls cannot). About 25 direct-writing tools (rolls, chat, combat turns, scene switch, quests, NPC building and more) now start their description with "Direct write.". The "go ahead" and autoApply rule now lives only on apply-planned-change instead of being repeated on the plan tools.

## v0.24.0 (released 2026-11-02): the live strip, the live screen and the Foundry live window, conditions for a number of rounds, no old dashboard in the guides

**Unchanged:** the module id, the socket channel, the `foundry-mcp-bridge.*` method prefix, the settings
namespace and the WebSocket port 31415; no tool or bridge method was added or removed. **Added:**
the optional `rounds` on a condition in `plan-actor-change`, `timed` on the combatants in the combat
state, and the module settings "AI Tool: Live window" and "AI Tool: Live window address". Update the
module and the bridge together. The Orange Pi builds the newest release tag, not `main` (D-126).

### Dashboard

- **Back under the first-load bundle budget:** the Pre-flight drawer loads from its own chunk, so
  the first load drops from 150.0 to 147.8 KB gzip (limit 150). The header button and the
  version banner stay in the entry.
- **More room in the first load:** the Advanced menu's dropdown code and the combat strip load from
  their own chunks (a plain Advanced button stands in until the menu arrives and opens it as soon
  as it does; the strip downloads right after the first render). The first load drops from 150.0
  to 144.6 KB gzip (limit 150).
- **Recent Changes, token moves (changes-token-moves):** in the new dashboard, on the Everyone tab, a run of moves of the same token by the same person takes one row ("Token "Ogre" moved 6 times", newest time) instead of one row per move. The row's Undo takes back only the newest move. Any other change in between ends the run; Foundry's Changes window and `/legacy` still list every move.
- **Feed, say what changed (feed-gm-change-wording):** the chip on a change made in Foundry names the feature behind it ("actor change", "page reveal") instead of "gm-change", and the AI rows of Recent Changes show the feature in words, in the new dashboard and on the old page (`/legacy`). The line beside it still says what changed and on whom.
- **GM page (third live-screen option):** `/gm` shows Foundry in one pane and the live strip (the
  same component as the Live screen and the Foundry window) in the other, GM only, behind the same
  login. A drag divider (also by keyboard), a layout saved per browser (strip right or left, or
  Foundry alone with the strip in its own window), and map picks in Foundry pick in the strip
  through the page. When Foundry refuses to be framed the page says so and offers to open Foundry
  in its own tab. Foundry needs two Cloudflare header rules on the play host to be framed (see the
  PR); players keep the plain Foundry link.
- **Live screen A, review fixes (#654):** Undo and Next turn on the live strip, the header Undo and
  the NPC initiative roll after Start combat now share the dashboard's guarded call, so a refusal
  because GM Actions are off shows the usual toast and a failure says so. The roll after Start
  combat only touches the NPCs of the fight just started (and says so when it cannot find them,
  instead of rolling in an older fight); a player-owned NPC-type creature put in the fight (a
  familiar, say) is now rolled for too. The page has one Undo (the header's), and the toast's
  pointer to the Turn on button now moves focus there.
- **Live screen A (opt-in):** a "Try the new live screen" link in the dashboard header opens a second
  view at `/?live=1`: one fixed page for the whole evening, with the live strip on top, Party always
  open, Handouts, and "What just happened" as one list (an "AI only" box, Undo on each line). The
  header carries a permanent "Undo: (the last change)" (one click, no confirm window unless the change
  is a destructive one), the Live play line, "How do I..." (the GM coach) and More (theme, old
  dashboard, back to the During view). The page does not rearrange itself and has no layout choice
  or banner. The During view stays the default. On this page Start combat also rolls initiative for
  the non-player combatants right after the fight starts (players roll their own), so starting a
  fight is two clicks.
- **The live strip page can be framed by Foundry:** `/?strip=1` now sends
  `Content-Security-Policy: frame-ancestors <DASHBOARD_FOUNDRY_URL origin>` (the dashboard itself
  when that is not set); no other page changes.
- **Live buttons show they are working:** Start and End session, Turn on, Start combat, Damage / Heal, the roll buttons (strip, Party and each member) and "Start the session log" say what they are doing ("Starting session...") and stay locked until Foundry answers; after 2 seconds they say "Waiting for Foundry...". A lazy panel that takes more than 200 ms shows "Loading..." in place.
- **Plain error toasts:** a failed change names what it was ("Combat change: ...", "The change timed out") instead of a tool id.
- **Start combat looks like a button** in the During bar, and Try layouts and the Full toggle are outlined buttons too.
- **GM Actions off:** the strip says that damage, conditions and rolls on the combatants need live play, with the Turn on button; Ask roll on each Party member is disabled with the reason, like the others.
- **Header:** when the module's switches cannot be read, the live play line says so instead of "all set". Turn on for tonight's log button reads "Start the session log and live play".
- **Live strip lows (PR #642 review):** Next turn waits for GM Actions and writes only (it is not a live-play write); the Damage form is not offered while a switch it needs is off. The Damage form and the strip share one busy lock, so a hit and Next turn cannot run together. After the form closes, Clear or a condition is applied, keyboard focus goes to the pick bar. The fight summary is one live region that stays mounted, small buttons have a 24 px minimum height, and the "may have applied" hint always follows a full stop.
- **"1 round" on the live strip's condition picker:** a toggle in front of the conditions; with it
  on, the next condition added lasts one round (`rounds: 1` through the planned change). The
  condition chip then says how long it has left ("Prone, 1 round") and "Poisoned, ended" once the
  time is up, with a hint to click the condition again to put it back. An ended timed condition
  used to look like a plain one.
- **Live strip (live-strip-component):** one combat row of creature cards with the portrait leading each (click to pan), numbered duplicate names, "dead" or "down, death saves" at 0 hit points, an always-present pick bar with Damage / Heal inline and condition chips, Next turn, End combat (one plain confirm) and Undo in the header, the roll bar with Again, and Show next handout. Opt-in at `/?strip=1`; the base screens A and B build on. The one-round condition duration is a separate item.
- **One roll choice:** the combat strip's roll bar and the Party card's now share one saved choice, so an out-of-date bar can no longer overwrite the other's.
- **Roll requests that got no answer:** the toast says "not confirmed ... it may have been sent, check chat" instead of "Not sent".
- **Damage / Heal after a failure that may have landed:** the form clears the amount, so a second press cannot hit twice. A failed plan keeps the amount.
- **After view:** the Discord summary posts only the public roll counts (and none from an older bridge that does not send them).
- Failure-path tests for the Damage / Heal form and quick rolls; the damage-undo demo take follows the new form.

### Module

- **Conditions that last a number of rounds:** `plan-actor-change` takes an optional `rounds` (1 to 100) for a condition. The plan builds it into the status effect as a duration in rounds; during a fight Foundry counts it down and it counts as expired after that many rounds, and `clear-conditions` (no names) removes it. The preview says "for 1 round". Exhaustion (a level) refuses it. This is the backend for the live strip's "1 round" choice.
- **Map picks go up to the GM page:** a Foundry page that sits in the GM page's frame (or was opened
  by it) posts the controlled token ids to it, to the dashboard origin only, and answers its
  "ready" message.
- **Live window (live screen B, off by default):** turn on "AI Tool: Live window" in the module
  settings and the GM gets a Live button in the AI Tool group and a small pin at the screen edge.
  It opens the dashboard's live strip in a window about 400 px wide next to the map, the same strip
  as the Live page. Controlling tokens on the map picks the same creatures in the strip, the window
  remembers its place and comes back after a reload, and the Combat, Party and Session windows are
  unchanged. "AI Tool: Live window address" holds the dashboard address when it is not this host on
  port 3100.
- **Timed conditions in the combat state:** each combatant carries `timed`, the rounds left on its
  timed condition effects by name (0 once the time is up).
- **Our styles no longer restyle Foundry's own forms:** the form footer rules are scoped to the Enhanced Creature Index window, the unused service-type rules are gone, and the connection pulse animation has a module-specific name. A test fails if a stylesheet of ours gains a selector that names none of our classes.

### Tooling

- **Context hard stop:** a PreToolUse hook (`context-stop.mjs`) denies edits, subagents and repo-writing shell commands once a session is at or above its hand-over line, and says to hand over now.
- **Prettier on edit:** a PostToolUse hook (`format-on-edit.mjs`) formats the `.ts`, `.tsx`, `.js`, `.mjs`, `.json` or `.md` file an Edit or Write just changed, when that file was prettier-clean at HEAD or is new.
- **Phantom context readings:** `context-alert.mjs` counts a reading only when the response before it was also big, so one doubled API response no longer triggers a handover.
- **Demo takes drive the current dashboard:** the demo harness (`scripts/demo`) opens the dashboard at `/` instead of the old page at `/legacy/`, and the helpers and takes use the current page's tabs, Tool Runner, confirm window, Pre-flight and Prep drawers. The Pre-flight take shows the guides instead of the old Features cards. The helper test now checks the ids against the current dashboard source.
- **`green --quick` covers more of the dashboard:** a change under `packages/cogm-dashboard/web/` now also runs the usage catalogue check, the dashboard build and the bundle budget, the steps CI failed on after a quick pass. The catalogue check also runs when a file it scans changes (dashboard `public/`, module `src/`). A quick run that touched dashboard web files ends with a reminder that screenshots are left to CI.
- **Stopped lanes reach the planner:** a lane that hands over at its context line now always
  messages the newest Planner, and the planner re-reads every claimed Backlog item on each wake,
  starts a successor for a stopped lane and archives the old session once its worktree is clean.
- **A check keeps the old dashboard out:** `npm run kit:test` (so CI and `npm run green`) now fails when a test, kit run, demo script, skill or guide names `/legacy/` or the old page's files, unless the file is on a short list of places that test the old page or its routes on purpose. The list shrinks as the old page's last tests go.
- **Context alert reads the real context after an advisor call:** a response that called the
  advisor tool reports usage summed over its two sampling passes, so the context hook saw about
  twice the real context (210 such responses since 2026-10-23, 38 false handovers). The hook now
  reads the last pass from `usage.iterations`.
- **Planner turns Remote Control on for itself:** new sessions no longer connect to Remote Control by
  default (the app setting is off), so finished lanes can be archived and idle notices work; the
  planner skill now switches it on for the planner session at start, so it stays reachable from the
  phone.
- **Green runs the light steps first:** `npm run green` runs the steps that need neither the build nor a heavy slot (hook, docs, Pi, Plan B and TV tests, the changelog check) before the first heavy step, so the heavy-check lock is held only for typecheck through the browser run. CI keeps its own order. `--from` and `--list` follow the reordered run order, so a rerun from a light step still runs typecheck.
- **Stale comments:** `heavy-lock.mjs`, `green.mjs` and `lane-merge.mjs` no longer say the pre-push hook takes the heavy lock.

### Fixes

- **Merge gate refusals say why:** each refusal commit in the vault's Merge train history now has the
  cause tags in its subject (`Merge train: refusal #649, 2/4 [ci-failing, review]`; `ci-pending`,
  `ci-missing`, `train`, `drift-<guard name>` and so on) and the reason lines in its body, so refusals
  can be counted by cause. The train note itself is unchanged.
- **A hand-dispatched CI run can no longer hide a merge-ref failure:** every `ci.yml` job name gets a
  `[dispatch]` suffix on `workflow_dispatch`, so `green --cloud` runs have check keys of their own. The
  `latestChecks` note records why an undated finished check ranks oldest.
- **`green --quick` runs the test kit checks:** the kit control tests (a new control without its skip
  row) when a usage-catalogue input or `scripts/test-kit/` changed, and the scenario check (`kit.mjs
check`) when the dashboard web app or `scripts/test-kit/` changed, so both fail locally and not first
  on CI.
- The merge gate counts only the newest run of each CI check. A PR closed and reopened to rerun CI
  against a fixed main no longer stays blocked by the old failure on the same head. A run that is
  still queued (gh reports its start time as 0001-01-01) counts as the newest; with equal or unknown
  times the worse result stays.
- **Green tree hash:** `worktreeTreeHash` copies the real index with the real index's mtime (floored to the second), so git's racy-stat check still re-hashes a same-size edit made in the second of the last git command. On Linux the plain copy got a fresh mtime and a second boundary between two hashes could return a stale tree (the CI flake in the worktreeTreeHash test); the new test pins the second and fails without the fix.
- **Start alert when main CI is red:** the start-alerts hook prints `main CI red since <sha> (<step>)`
  when the newest finished CI run on main failed (cancelled runs are passed over; it stays silent when
  `gh` is missing or offline). `START_ALERTS_MAIN_CI=off` skips it.
- **Planner skill: "Main is red" step:** within 15 minutes revert the last merge or raise the limit by
  one line with a Backlog item, no other merges while main is red, then the proper fix as a normal lane.
- **Edit guard test no longer flakes on a slow runner:** the "100 KB single token" test keeps its
  unread-over-the-cap assertion and uses a generous time bound.
- **No double writes from a double click:** the bridge answers a repeated Apply, Undo or session
  start or end (same arguments, same person) within 3 seconds with the first result instead of
  running it again, so a double click cannot apply a guarded write twice. Other tools, such as
  attacks, dice rolls and Next turn, run every time, and a failed call can be retried at once.
- **Tests:** the live screen's "Rolled initiative" toast check looks inside the toast stack, so Radix's repeat of the text in its screen-reader live region no longer makes it fail with a strict-mode violation on a slow runner. The `toast` test helper takes a regex and `exact`. The app shows each toast once.
- **NPC attacks use the GM's targets:** `use-npc-activity` reads the tokens targeted in Foundry the way `get-targets` does: the bridge user's, else an active GM's, so it works when the bridge runs in another GM's browser.
- **Play stats count public rolls per session:** each session in `get-play-stats` carries `publicRolls`, `publicCrits` and `publicFumbles` (blind, GM, self and unrecorded rolls left out), so the After view can post roll counts to Discord without leaking private ones.
- **Prep digest:** when the encounter scan stops at its 100-note limit, the digest says so in its own warning instead of folding it into "could not be read".
- **Docs:** the prep tool-set size figures in `docs/reference/TOOL-SETS.md` match the measured size.
- **Party: one Exhaustion chip, however often the drawer redraws:** the chip was added to the
  member's own condition list on every render, so a second render showed "Exhaustion 1" twice and a
  third thrice. It is added to a copy now. This was also what made the Live screen screenshots flake.
- **Planner playbook:** the "Main is red" step names the oldest run of the unbroken red streak (cancelled runs skipped) as the commit to revert, and the main CI listing uses `-L 15` like the start-alerts hook.
- **Imported quests show their title on the player page:** a quest made from an Obsidian note now starts with its title as a heading, so the Quests card shows the quest name instead of "Quest Details".
- **Two PRs that fit the dashboard budget alone can no longer turn main red together:** the merge
  gate's drift check now builds the dashboard and runs the bundle budget on the trial merge with
  the newest main whenever the branch or main since the merge base touched `packages/cogm-dashboard/` or `shared/`.
- **Budgets warn before they fail:** the dashboard bundle budget prints a GitHub warning when the
  first load has under 2 KB left (a raise must leave 2 KB or make something lazy), and the tool-set
  size test adds the same annotation under 500 characters.
- **CI runs on main are no longer cancelled by the next merge,** so a red on main shows on the commit
  that caused it.
- **use-item wording:** the tool text says plainly that, with no dialog on a GM browser without a canvas, the chat card Attack button reads the targets of whoever clicks it.
- **Tests:** the combat strip double-click test waits a short settle and checks that only one apply was sent; the use-item test checks the Attack-button sentence.
- **use-item on a no-canvas GM:** the answer and the tool description now say no dialog opens there,
  and that the chat card's Attack button reads the targets of whoever clicks it.
- **Tests:** the combat strip "a double click sends one plan" e2e waits for the apply instead of
  racing the form closing; the quest import test covers a note with its own top-level heading.
- **Undo by data, narrower tie:** only the group's own records from the first AI item delete on
  (from the first AI delete when no item was deleted) can tie another browser's dependent deletes
  to an AI change through the actor rule; a concentration end from before it stays the person's own
  action. New tests cover an item delete with the group's own concentration end, and filing by time
  among two AI changes.
- **Undo: a dependent effect deleted in another browser:** when dnd5e deletes a dependent (the
  effect concentration put on another actor, a template, a region, a summoned token) in another
  browser logged in as the same GM user as the bridge, the change history now files it under the AI change that ended
  the concentration by the deleted effect's own data, so the undo plan puts it back ("Also
  restored"). It no longer shows as a separate action of that person.
- **usage-report.py:** a response that called the advisor reports its last executor pass as the context (it was the two passes summed, about double), and its cost now includes the advisor's own pass.
- **Use item with a target, no canvas:** `use-item` with `targets` now sets the target when the only GM online is the headless Assistant GM on the Pi (client setting `core.noCanvas`). It fills the user's target set with the scene's token documents, which dnd5e reads for the use card, and clears the set once the card is made. On that client no dialog is opened (nobody can click it): the first activity is used, and the attack or damage roll is left to the buttons on the chat card; the answer says so. A GM whose canvas is still loading keeps the old "targets not set" answer. Any GM who turns the canvas off in their own client settings gets the headless behaviour too.

### Pi

- **Vault sync check and time zone (stage 20, Obsidian O8):** `scripts/pi/remote/20-vault-sync.sh` reports where the GM vault
  sits and on which disk, which PCs are connected, every `.sync-conflict-*` file (the same note changed on two PCs) and whether
  the Pi is on `Europe/Copenhagen`. It only reads unless `SET_TIMEZONE=1` (snapshot and OK first), and never touches a vault
  file. Tested with two real Syncthings in the ARM64 container.
- **The Pi's system runs from an NVMe SSD:** the card only boots it. PI-SETUP.md "Moving to NVMe" now
  records the manual move (DietPi's Transfer RootFS is not offered on this board), how to redo it,
  how to roll back, and what a rebuild and the snapshot restore mean with card plus SSD.

### Test kit

- **The dashboard sweep drives the React dashboard:** `dashboard-controls`, `dashboard-login-split`
  and `dashboard-write-flows` open `/` instead of the old page, and the control table and page helpers use
  the React ids. Controls only the old page has (pause, the AI tab, tone, model, feature cards) are `skip`
  rows "old page only". The kit no longer names the old page anywhere.

### Documentation

- **No old-dashboard text in the guides:** the GM guide, the dashboard reference, the feature list, "never and only if", troubleshooting, the READMEs and the runtime test plan no longer describe the old dashboard page (status lights, Features cards, AI commentary with Ask and Post to chat, Pause, Diag AI, Tone, Model, the storage banner). They describe the page at `/` only.

### Orange Pi

- **Stage 11, owed world switches:** a `world-<id>.switches-pending` marker left by a failed run is now cleared when the world is replaced by a push-back or a run with `WORLD_SWITCHES=0`, and when `WORLD_SWITCHES=0` runs on the kept world, so a later plain run no longer sets switches the GM gave up on. `WORLD_SWITCHES=1` together with a Plan B push-back is refused up front, the failure message no longer says `0` "leaves" the switches, and the stage ignores a dropped SSH connection (`trap '' HUP PIPE`, as stages 14 and 19 do; its run log is a separate change).
- **Tests:** stage 19 has a test for a failed read of the picture now in the world (nothing written, nothing stopped), and its runuser pattern is looser.
- **Stage 11 run log:** stage 11 now logs the lines it prints itself from the bundle check on (not the output of the tools it runs, such as the driver), with a time, to `/var/lib/foundry-import/world-run-<time>.log` (root only), like stages 14 and 19. It already ignores a dropped SSH connection while Foundry is stopped (`trap '' HUP PIPE`); now the Pi keeps the story of such a run. The closing summary goes into the log too.
- **Docs:** `docs/dev/PI-SETUP.md` "World switches" and the stage 11 header describe the owed-switches marker, how `WORLD_SWITCHES=0` clears it, the refusal of `WORLD_SWITCHES=1` with a Plan B push-back, and the log. The push-back refusal test now also checks that it comes before Foundry stops.

### Session notes

- **Consent file:** `consent set` refuses to rewrite a file whose `players` has an entry that is not an object (it would have been dropped, and it may be a "no"), and keeps other top-level keys when it rewrites.

### Pi scripts

- **Plan B push-back takes `-PiModules`:** `push-back.ps1 -Modules '' -PiModules id1,id2` builds a bundle for a world whose modules are already on the Pi, without shipping them (it passes the list on to `push-world.ps1`). This lets the Pi-side rollback drill run on the training world without touching the campaign's module folders.

## v0.23.0 (released 2026-10-30): paper nights, the rules check and rules search, waiting for game events, the NPC turn assistant, the Tarokka table, Pi stage scripts, Obsidian and test kit work

**Unchanged:** the module id, the socket channel, the `foundry-mcp-bridge.*` method prefix, the settings
namespace and the WebSocket port 31415. **Added:** the bridge queries `playerRoll`, `getLevelUpOptions`,
`getSpentActions`, `planCombatChange`, `planPaperSync` and `searchRules`, and five tools (the bridge
serves 98, up from 93): `get-level-up-options`, `search-rules`, `wait-for-game-event`,
`plan-combat-change` and `plan-paper-sync`. The `roll-request` session event now carries
`details.targetUserId` (older modules fall back to the whisper list), and `get-combat-state`
combatants carry `img` and `tokenUuid`. **Removed:** the module's `getTarokkaReading` query (the
reading is no longer read module-side). Update the module and the bridge together. The Orange Pi
builds the newest release tag, not `main` (D-126).

### Tooling

- **One advisor call per PR:** the lane skill now asks for one `advisor` call a PR, after the work
  is committed and before the PR opens, named in the PR handover and the `- progress:` line (it was
  two; measured 0.7 a PR). `npm run usage:week` prints the calls per merged PR next to the
  `Advisor calls (main sessions)` line, and adds `advisorPerPr` to `--json` and `advisor-per-pr` to
  the weekly check note. The lane skill also makes the API review runner the default review path
  until its credit ends on 2026-11-14.
- **Advisor calls in the weekly check:** `npm run usage:week` counts the `advisor` tool calls made in
  main sessions, prints them as one line, and adds them to `--json` and to the `Weekly check.md`
  section (`advisor-calls`). The lane skill now asks for one advisor call before coding and one
  before the PR.
- **CodeQL cache cleanup:** a new workflow, `codeql-cache-cleanup.yml`, deletes old
  `codeql-overlay-base-database-*` Actions caches nightly and after CodeQL runs, keeping the newest
  two per branch, config and language. CodeQL saves a JavaScript cache of about 330 MB on every push
  to main and never removes the old ones, so 60 of them filled 9.4 GB of the repo's 10 GB cache
  limit and evicted the npm caches. The job fails if a cache it tried to delete is still there.
- **CI on the PR head is the green for lanes:** the lane skill now says a lane runs quick local
  checks, pushes, and lets CI be the full green. The full local `npm run green` is for a request or
  for what CI cannot see (Windows-only local behaviour such as the heavy lock and the `.husky` hook
  path).
- **`npm run green -- --quick`:** typecheck and unit tests of the packages a branch touched against
  `aitool/main`, the node tests of changed scripts and hooks, and the dashboard e2e specs it
  touched. It takes no heavy-check lock.
- **The pre-push hook** runs only the em-dash check now (a second, no lock). The lint ratchet and
  the typecheck are left to CI; waiting for the heavy-check lock made the hook take a median 22
  minutes.
- **The merge gate builds `shared` when it has to:** `drift-check` (which the gate runs from main's
  copy) now builds `@gnuminator/shared` in the lane checkout when `shared/dist` is missing or older
  than `shared/src`, before the mcp-server tests run, so a docs-only lane no longer fails with
  "Failed to resolve entry for @gnuminator/shared". A failed build stops the check with its output.
- **`npm run green -- --cloud`:** runs the checks on GitHub instead of the PC, for when the local
  heavy-check queue is long. It refuses a dirty tree or a HEAD that is not pushed to `aitool`,
  reuses the CI run already started for that commit or else starts `ci.yml` by workflow_dispatch,
  waits, and prints one line: OK with the run URL and time, or the failed job, step and URL. It takes
  no heavy-check lock and runs nothing locally. The lane skill says when to use it.
- **The heavy lock stops counting a running holder's memory twice:** another run is admitted when
  the PC has, for each holder, only the part of its expected peak it has not used yet (estimated
  from the fall in free RAM since the oldest holder was admitted, credited once, and never below
  1 GB a holder because other programs growing also lower free RAM), plus the reserve. Before, a
  green that already used 3 GB was still reserved at the full 5 GB on top of a free-RAM figure that
  excluded those 3. Lint-only holders (lint-ratchet, the drift check's lint guard) count at a lower
  peak (`lightPeakGb`, 3.5 GB, settable in `~/.foundry-ai-tool/heavy-lock.json`). Each admission
  now records the free RAM at that moment (`freeGb` in the owner, `pendingGb` in `admissions.jsonl`).
- **Lint baseline lowered:** after the Lint zero 10a, 10b and 10c rounds the ratchet baseline drops from 2542 to 295 warnings, so the cleared rules cannot creep back.
- **Lint warnings are errors (D-109):** every ESLint rule that used to warn now fails `npm run lint` and CI, and the lint baseline is 0.
- **Lint wording after the zero baseline:** the lint ratchet header, the CI step names and
  `DEV-SETUP.md` now say errors, not warnings.
- **Caught errors are linted:** `caughtErrors: 'all'` is on. The three unused `catch (error)`
  bindings became `catch {`.
- **Low mode follows pace:** the planner sets the context hook's low mode (handover at 200k and 250k)
  only while weekly usage is on or above pace, the share of the week gone since the reset, instead
  of at a fixed 50%. Planner and lane skills and the hook comment say so.
- **Review runner pins the head and has a small-delta mode:** the runner now reads the PR head when
  it plans and checks it again just before the SDK starts (nothing booked if it moved) and before it
  writes the note (no note, so no round is counted, if it moved), so a push during a review can no
  longer leave a note for an old sha. `--delta <sha>` writes a short sha-bound note for a docs, test
  or changelog commit, or a merge of main that leaves the PR's own files alone, after a Merge note
  for `<sha>`, with a small budget and no `--allow-round3`; a change to the PR's own code is refused
  and stays a normal round. The lane skill says to wait for CI green on the head before the last
  review round and to use `--delta` for small commits after a Merge.
- **Live sweep step 25 explains its rare failure:** when "an AI-ended concentration" finds no
  "Also restored" note, the message now names the cause seen on 2026-10-30: a second GM browser
  logged in as the same user on the test server also runs dnd5e's dependent delete and can win the
  race, so the journal files the dependent under that browser's own action. The foundry-test-env
  skill says to keep one GM browser per test server. No product code changed.
- **`npm run usage:now`:** writes the vault note `Usage now.md` that the PM board's Today view reads, from the plan percentages passed in (`get_usage`) plus the `usage:week` check numbers. The planner skill says when to write it (each planner start and before each lane start).
- **Skills:** the planner skill names the `- progress:` line as the ready state, moves the Planner title step to "Starting lanes", renames the old planner "CLOSED (handed over DATE) Planner" before detaching, and tidies long lines; the lane skill says what to do about the worktree hold when no planner is left.
- **Dashboard screenshot baselines before the PR:** `npm run visual:baselines -- <branch>` starts
  the new `visual-baselines` workflow, which renders the screens and story shots in the same
  Playwright image as `dashboard-visual`, and unpacks the changed or new PNGs into the checkout.
  Commit them before opening the PR so the first PR run is green. The lane skill now says so.
- **Dashboard screenshots run in 4 parallel CI shards:** the `dashboard-visual` job is now four
  `dashboard-visual-shard` jobs (`--shard=i/4`, same image and baselines) plus a summary check still
  named `dashboard-visual (screenshots)` (the gate judges every check, shards included, so it needs
  no change; the visual part takes about 5 minutes instead of 14). The diff report is one
  artifact per shard (`dashboard-visual-report-1` to `-4`). The baseline refresh workflow stays a
  single run.
- **Weekly check note for the PM board:** `npm run usage:week -- --write-vault` writes the numbers
  against the D-122 targets into vault `Weekly check.md`, one section per week, for the board's
  Week page. The planner skill's weekly check step runs it.

### Session notes

- **Notes run by themselves after a game night:** `tools/session-notes/register-auto.ps1` registers a Windows scheduled task (hourly and at logon, catches up after the PC was off) that runs `auto.ps1`: transcribe, write the notes, publish to the GM-only journal. A usage-limit pause continues the next hour.
- **Consent gate:** nothing is transcribed, written or published unless every speaker has a recorded yes in `consent.json` (`session-notes consent set | list | check`). A blocked session shows as "waiting" with the reason in the After view.

### Process tooling

- **Lane heartbeat:** `npm run lane:beat -- "<lane>" "<step>"` (`scripts/lane-beat.mjs`) writes `- last seen: <date time> <step>` under the lane's claim in the vault Backlog at each milestone (claimed, PR open, review, fixes, ready to merge, handed over; the `lane` skill says when), so the PM board's lane card shows the step and its age and its stale rule counts it. A vault problem only prints a warning.
- **Merge train on the PM board:** `scripts/lane-merge.mjs` writes the merge train (count, last roundtrip, last event) to the vault note `Dev/Foundry AI Tool/Merge train.md` on every merge, every `--train-reset` and every refusal, so the board's Today card shows it. A vault problem only prints a warning and never fails or undoes a merge; `--dry-run` writes nothing.
- **Test server locks on the PM board:** `scripts/test-env/lock.ps1` writes each test server's lock state (A, B, C: free or held, the holder's title, since when, queue length) to the vault note `Dev/Foundry AI Tool/Test servers.md` on every take, release (steal included), queue and leave, and `lock.ps1 publish` writes it again. A vault problem only prints a warning and never fails the lock.
- **Heavy-check lock:** `scripts/heavy-lock.mjs` is a machine-wide lock (one slot by default, `HEAVY_LOCK_SLOTS` for more, a folder under the temp directory) so only one heavy run goes at a time. `npm run green` takes it per heavy step (type check, lint ratchet, build, test suites, e2e), the pre-push hook per check, `lint:ratchet` around its ESLint pass and the merge gate's drift check around the lint, mcp-server and write-gate guards (through the script's CLI, since the gate's copy of `drift-check.mjs` may not import other files). A run that has to wait prints `heavy-lock: <run> waits for <holder> ...`, then every minute; a lock whose process is gone or older than 1 hour is taken over; after 60 minutes (or on any lock problem) the run goes on without the lock and does not wait again, so the lock never blocks the gate. Exit codes and output lines of the checks are unchanged. ESLint `--cache` is not used: the type-aware rules read other files' types, so a per-file cache can go stale.
- **Lint zero, character tools:** `packages/mcp-server/src/tools/character.ts` has no ESLint warnings left. Bridge replies and actor data are read through the narrowing helpers in `tools/bridge-data.ts` instead of `any`; no change to what the tools return.
- **Lint zero, compendium tools:** `packages/mcp-server/src/tools/compendium.ts` has no ESLint warnings left. Bridge replies and Foundry item data are read through small narrowing helpers (`tools/bridge-data.ts`) instead of `any`; no change to what the tools return.
- **Lint zero, dnd5e tools and system adapters:** `tools/dnd5e/` (add-feature, npc, features) and `src/systems/` have no ESLint warnings left. The system adapter interface and the add-feature response builders use small named types (`tools/dnd5e/types.ts`, `systems/data.ts`) instead of `any`; no change to what the tools return.
- **Mirror tests under load:** the temp-folder teardown in the Obsidian tests (`packages/mcp-server/src/obsidian/`) goes through `rmTmp` (`src/test-support/rm-tmp.ts`, `fs.rm` with retries), so a locked folder on Windows no longer fails with ENOTEMPTY, and the mcp-server vitest test and hook timeouts are 30 s instead of 5 s, so the gate's drift check and parallel green runs stop refusing a PR on load-sensitive tests (`mirror-pump-flake`).
- **One Foundry app folder for the test servers:** the folder the test servers start Foundry from now comes from one machine-wide file, `appdir.txt` next to server A's `lock.json`, instead of each worktree's gitignored `local.json`, so every checkout runs the same Foundry version. `status.ps1` prints the version it will start and warns when a `local.json` `AppDir` disagrees; `status.ps1 -SetAppDir <folder>` writes the file.

### Process

- **Lane link on the claim:** a lane writes its own session link as a `- link:` line under its claim,
  so the PM board's lane card can open that session in the desktop app. The `lane` and `planner`
  skills say so (board-lane-link).
- **Lanes report in the vault:** the `lane` skill has a lane write a `- progress:` line (PR, head sha, review note) on its Backlog item at "ready to merge" and at handover, before any message, and never message a session id from its brief. The `planner` skill reads those lines, does not message idle lanes above about 150k, detaches its lanes before it hands over, and writes no planner id in briefs.
- **Reviewer agents in the lane skill (I-143):** the lane skill says when to run the three read-only review agents before the formal review. All three agents now ask for the PR description and a checkout at the head sha, and the chat-mode wording in the guarded-writes agent is corrected.

### Pi

- **Board status report (stage 16):** a systemd timer on the Pi sends a small read-only health report (up, disk free, last nightly backup, Foundry up or down with the Foundry and dnd5e versions) to the PM board once an hour, over Cloudflare Access with a service token kept in a root-only file. The board shows it on Today, red when the backup is older than 30 hours or no report came for 3 hours. Not installed yet: it runs in the Saturday Pi sitting.
- **Join page look (stage 19, backlog join-page-look):** the page players see before they log in can now get a
  background picture and a written description of the world. `scripts/pi/remote/19-join-page-look.sh` stops Foundry,
  puts the picture in the world's folder, sets `background` and `description` in `world.json` (Join Page Theme and
  Next Session untouched), starts Foundry again and checks the join page. It has a dry run, needs a snapshot from
  today and nobody online, saves the old values and has `UNDO=1`. It is a stage and not a GM script because
  Foundry accepts the world edit only from the full Gamemaster role, which the Assistant GM does not have. The
  picture itself is campaign art and is not in the repo.
- **GitHub Actions runners on the Pi (stage 17):** two self-hosted runners for the PM board's workflows
  (obsidian-vault and the board repo), so board builds no longer use GitHub's free hosted minutes. They run as
  their own user with no access to the game's files or ports, and a gate timer keeps them stopped while a play
  session is marked (builds wait and run afterwards). A PC helper hands over the one-hour registration token
  without printing it (board-local-deploy).
- **Pi clock stays under NTP (stage 18, backlog pi-ntp):** DietPi's default time sync is "boot + daily",
  so `timedatectl` said "NTP service: inactive" and the clock could drift between syncs, which Cloudflare
  Access tokens and the board's hourly report depend on. `scripts/pi/remote/18-time-sync.sh` switches DietPi
  to its daemon mode (`dietpi-set_software ntpd-mode 4`), with `DRY_RUN=1`, `CHECK=1` and `UNDO=1`, and
  waits until "NTP service: active" and "System clock synchronized: yes".
- **World switches (G0):** stage 11 now sets the AI Tool and dnd5e switches a world starts with (Handouts,
  Party, Tarokka and the other live-play writes, Allow Write Operations, GM windows, Auto-apply downed set to
  all, Item Piles trading) in every world it installs or resets, so a reset training world no longer starts with
  them off. A kept world gets them with `WORLD_SWITCHES=1` (its settings are copied to prev first); a Plan B
  push-back never does. The list and the reason for each value is in `docs/dev/PI-SETUP.md`, "World switches".
  Upload `scripts/pi/remote/world-switches.mjs` to `/root/` before the run, or add `WORLD_SWITCHES=0`.

### Fixes

- **Bridge link:** a response frame from the module with no `data` now rejects its pending query with "Query response had no data" instead of deleting it and throwing, which left the tool call waiting forever (its timeout had already been cancelled).
- **CI python-tests can no longer hang on a slow apt mirror:** the ffmpeg install is bounded (5 minutes, short per-download timeouts) and a failure only skips the narration render tests with a warning; the job also has a 20 minute limit.
- **CI:** in the Python test job the ffmpeg install now bounds each apt-get call on its own (`timeout -k 20`, 120 s for update and 180 s for install), so an apt that ignores the first signal gets a kill 20 s later. The apt network timeout also covers https mirrors.
- **Live Feed damage line:** every damage line in the Live Feed now reads "Wolf 1 took 5 damage (HP 11 to 6)" with the hit points before and after (it showed them only at 0 HP). A Damage or Heal apply from the dashboard also names the type ("took 5 fire damage") and its separate "Applied: ..." row is folded into the line. A change that does more than hit points (a paper sync, say) keeps its row. Recent Changes is unchanged.
- **Undo of a drop to 0 HP:** dnd5e's follow-ups of an AI change (Unconscious and Prone when a character goes down, Bloodied and Unconscious removed by the undo) stay in the AI change's group when they start up to 3 seconds after the write (the limit was 0.3 seconds), so a slow link no longer shows them as someone's own change next to the undo. The 3 seconds count from the write itself, and Next turn and initiative from the bridge always start their own change, so a click on the strip right after a Damage apply stays your own change. A hand edit in Foundry within 3 seconds of an AI change on the same thing can still be grouped with it.
- **End combat and the other combat tools:** End combat, Next turn, set initiative, roll initiative and the combatant picker act on the fight the combat strip shows, also when the GM browser that answers views another scene than the fight is on (they said "No active combat" there, though the dashboard and Foundry's tracker showed the fight). Of several encounters the started one wins, then the newest.
- **Live Feed combat lines:** "Combat ended after 1 rounds" and "Combat started with 1 combatants" now
  read "1 round" and "1 combatant" (the player feed already did).
- **Neutral names in tests, part 2:** the guarded-write, session-notes, player-visibility, preflight, secret-terms and theme tests use invented names instead of Curse of Strahd characters and places. World ids stay `curse-of-strahd`.
- **Neutral names in scripts and tests, part 3:** the Pi stage tests, test kit tests, Tarokka specs, combat tests, livekit recorder, session-notes and session-pipeline tests use invented names instead of Curse of Strahd characters and places. World ids (`curse-of-strahd`, `strahd-kit`) and the Tarokka `strahdLocation` position stay.
- **Demo recorder fallback:** `FOUNDRY_DEMO_GRAB=gdigrab` makes `demo:take --recorder ffmpeg` capture with gdigrab instead of ddagrab, for a night when ddagrab opens the screen but never delivers a frame (video-voice lane).
- **Merge gate after #531:** the drift check no longer runs the MCP modern-client probe test,
  which needs a built `dist/index.js` that its trial-merge worktree never has. Since #531 every gate
  refused on it. CI and `npm run green` still run the probe after a build.
- **Flaky dashboard e2e test:** the "GM Actions gate shows the docked Pre-flight" test clicked in the Party drawer before Pre-flight had docked, so Pre-flight floated over Party and Party stayed open. The test now waits for the docked Pre-flight first. No product change.
- **Flaky audit test:** "keeps every history line even past the ring size" no longer does 505 fsync'd rewrites in one test (it timed out at 30 s on a loaded disk); it seeds a full ring in one write and appends 5 more. The audit code is unchanged.
- **Undo of a plan whose token the GM already deleted:** undoing a plan that created several
  documents no longer refuses the whole undo when one of them is gone (a spawned token killed in
  play). The rest is removed, the change history says which one was already gone, and a redo puts
  back only the ones the undo removed.
- **Session notes after a redo:** undoing the undo of a session-notes put brings the notes back to
  "in Foundry" (the Recap is queued for reveal again), not only the journal.
- **Foundry link:** a query whose send fails is dropped at once instead of lingering for up to two
  minutes.
- **A refused write names the switch to turn on:** when "Allow Write Operations" or a feature switch is off, the refusal now gives the switch exactly as Game Settings shows it ("AI Tool: Handouts (writes)") and where it is (Game Settings, Configure Settings, the AI Tool section), instead of `The "handouts" feature is switched off in the module settings`. The dashboard shows it as a hint, not a red error.
- **Handouts drawer says why Reveal next would be refused:** while "AI Tool: Handouts (writes)" or "Allow Write Operations" is off, the drawer shows a notice with the switch name and where to turn it on. Creating a quest journal, queueing and reordering never needed the switch; only the reveal itself does. That is what stopped both training tests (the switch was off in the reset training world).
- **Heavy-lock test with more slots:** the test that two runs started together queue one after the
  other now pins one slot, so it no longer fails on a PC where `HEAVY_LOCK_SLOTS` is set to more
  than one.
- **wait-for-game-event:** the reply carries `gap: true` when the `sinceTimestamp` is older than the oldest event the server still remembers (some events were dropped); dead code removed; tests for the handler, abort on a closed connection, the event-type list and the play-log hook. A wait for any event no longer wakes on the AI's own changes and roll requests.
- **Dashboard rate limit:** the asset limit is 5,000 per 10 seconds, the comment says one bucket per tunnel, and a test shows the assets still answer when the page limit is used up.
- **Join form on Foundry 14.369:** the Pi Assistant GM and kit-session logins, the player-creation check, the demo recorder and the table viewer now pick the user from 14.369's `<select id="join-username">` as well as typing it into 14.368's text field.
- **Lint zero (D-109, lane 10b, part 1):** the scene, quest, campaign and actor-creation tools use typed bridge replies instead of `any` (508 fewer lint warnings). No change in what the tools return.
- **Lint zero (D-109, lane 10b, part 2):** the token, movement, combat, dice-roll, ownership, chat-log, diagnostics, session-log, effects, encounter and resources tools, the tool router and the small utils use typed bridge replies instead of `any`. No change in what the tools return.
- **Lint zero (D-109, lane 10b, part 3):** the server entry point, backend client and the bridge connector and client use typed messages and replies instead of `any`. No change on the wire.
- **Play recorder create hooks:** the actor, item, effect and token create handlers expected Foundry's old four arguments, but Foundry 14 passes three (document, options, userId). They read the options as the user, so create records had no user name. They now take three, and the tests call them the way Foundry does.
- **Item, spell and feature cards reach the Live Feed:** posting a card to chat now shows "Akra used Bless" in the Live Feed, with or without a roll, and a PC's use shows on the player page. A whispered or blind card stays GM-only.
- **Review lows from the item-use feed and Live Feed down line (#495, #497):** the item-use
  session-event test now speaks as a real player character and covers an NPC card; the play
  recorder tests check the user id on item, effect and token records; `get-session-log` lists
  `item-use`; an item use gets the roll rail in the Live Feed; stale "dropped to 0 HP" wording is
  updated in the co-GM prompt, the GM guide and the storybook fixture.
- **Module pages for the board's picker:** the Item Piles title line and one FXMaster verdict sentence
  now follow what the module picker page reads (title `# Name (`id`)`, no players' spoiler words), so
  its data builds again after batch E.
- **Module page monks-player-settings:** the verdict and the first gotcha now lead with the caution that the
  author's manifest claims Foundry 13 only, so the module picker no longer reads it as certified for 14.
- **Module rehearsal zip check:** the zip reader now also checks that the entries it read add up to the directory size the zip states, so a zip with a too-low entry count can no longer hide names. The version mismatch message got its missing space.
- **Module rehearsal write sweep:** the `live:sweep` step ran the read sweep (`live-read-sweep.mjs`); it now runs `live-write-sweep.mjs`, the sweep the step is named for.
- **Pi nightly backup: the skip marker is dated:** when players stay online all night the backup is skipped and a marker is left. The marker now holds the date, and the "back up anyway" rule applies only when it says yesterday. A manual run or a stage 6 rerun the evening after a skipped night waits for the players and skips again, instead of stopping Foundry under them. A marker from the earlier version (empty) is not trusted. Reaches the Pi with the next stage 6 run.
- **MCP probe test cleanup:** the modern-client probe test waits for the wrapper processes it started to exit before it removes its temp folder, and removes it with the retrying `rmTmp`. This ends the occasional `ENOTEMPTY` failure on CI.
- **Session notes, undo and redo (PR #443 review lows):** undoing a planned undo or a planned redo
  (`undo-change`) now brings the session notes back, or sends them to staged, like the other undo
  paths; a redo reads the pages back from the put and does nothing when the journal was deleted by
  hand; the "Recap was revealed" refusal also covers undoing a redo; the "Left alone" line of an
  undo now says the document "was already gone when the undo reached it".
- **The TV (PR #400 review lows):** the Table user carries a flag, and the handout receipts, the
  "all players" ownership, play attendance and the player count of
  `get-world-info` leave it out. `plan-table-viewer` refuses when a GM user has the name, or when
  the users cannot be listed. The module only creates a User for the `table-viewer` feature (or its
  undo), with a role of Player or lower and no password. The TV script also refuses when a browser
  holds the profile's lockfile, understands a Foundry address with a path prefix
  (`https://host/foundry`), and the guide puts `-NoExit` in the Startup shortcut.
- **Review lows from 2026-10-28 (I-126, I-078, I-139, I-149):** the rules check writes "the grappler's
  Strength modifier" and "the shover's Strength modifier", and has tests for finding an activity by
  id and for the looser Grapple or Shove name match. The Party drawer's "Who would notice" row has
  an e2e test. A new player vault says "this page is still empty" instead of pointing at sections it
  does not have, and Campaign Home has a first-use note. In the Tool Runner, text areas keep their
  3.2rem minimum height and the footer always reserves two lines for the error or waiting message.
- **Roll-request buttons apply conditions:** the chat buttons that `request-ability-check`, `request-attack-roll` and `request-player-rolls` (ability, skill, save) post now roll through dnd5e's own actor and attack-activity API instead of a plain `1d20` formula, so poisoned and other conditions, advantage sources and Automated Conditions 5e apply (a poisoned player rolls `2d20dis`). An attack button now also adds the weapon's real to-hit bonus. The DC still rides on the roll and the card is still marked rolled. Initiative and custom rolls, an attack with no matching weapon and a roll dnd5e does not make still roll the plain formula. An attack button spends ammunition like the sheet does, and a GM or dashboard click leaves the target AC off the player's card. Kit scenario `module-ac5e-roll-mode` now clicks the buttons and expects disadvantage.
- **Roll requests use the player's assigned character:** a roll button asked for a player rolled for the first actor that player owns, so a player with more than one actor (an alternate character, a familiar) could roll with the wrong bonuses, or fall back to a plain d20 when the weapon was on another actor. It now uses the character assigned to the player in User Configuration, and the first owned actor only when none is assigned.
- **Rules check, review lows:** a second Healing Word (or other repeat) is now counted in the pre-check before a use or attack; unlinked tokens that share one actor no longer share the spent-actions ledger (nothing is claimed for them); a rules version the GM stored on the actor wins over detection; the spell level is read from the usage card first (scroll casts count as spells).
- **Rules search:** a background rebuild of a rules pack index that has not finished after 60 s counts as failed, so one hung pack no longer blocks the refresh of the others.
- **Scene tools work with no canvas:** `get-current-scene`, `get-token-positions`, `measure-distance`, scene state, the player-visible scene and token placement now fall back to the active scene when the client has no canvas (the Pi's Assistant GM runs with core `noCanvas`, which left them failing with "Scene not found").
- **Session notes say when Claude is logged out:** when the `claude` command on the PC has lost its
  login, the notes run now stops at the first scene and writes "Claude is not logged in on this PC
  (open a terminal, run claude, then /login)" to `notes/status.json`, instead of trying every scene
  twice and reporting only "kept raw" with no reason.
- **Session notes calls are much lighter:** each Claude call of the notes writer no longer loads the
  PC's connectors, skills and settings (about 180k tokens of context per call; a 5-line test
  recording went from 365k to 10k input tokens).
- **Session notes consent:** `consent set` now also refuses to overwrite a consent.json that is not an object or whose `players` is not an object.
- **Pi join page look:** stage 19 keeps the old picture by reading it as the foundry user instead of root `install`.
- **Settings path in switch-off messages:** the message that tells you which Foundry switch to turn on now says "open the Settings tab, Game Settings, Foundry AI Tool" (Foundry 14 has no "Configure Settings").
- **Version tracker tooltip** says the tracker is on by default, and the "Live play, apply without confirming" hint no longer claims the dashboard's Damage and Condition buttons skip the confirm step.
- **Dashboard:** the stream status `lastPollAt` now moves with each successful poll. It stayed at the first poll time while events flowed (seen on the Pi), because the status is only published when something else changes. The time is updated quietly, with no extra message to the browsers.
- **Clearer Tarokka card errors:** a card in the wrong deck, or given by name, now gets an error that
  shows what a card id looks like (`swords-7`, `raven`). The cookbook example says Claude passes ids.
- **Tool size figures refreshed:** the totals in the tool sets page and the README match the real
  tool definitions again.
- **Tarokka clear:** `clear: true` with a `source` or `userId` is now refused with a clear message instead of silently clearing and dealing nothing. The Obsidian notes say "No current reading" after a clear, and an archived reading is described as no longer current (replaced or cleared). A test covers a clear plan that goes stale when a reading is imported after it.
- **Test environment shows ribbon portraits:** `scripts/test-env/start.ps1` now gives the test dashboard `DASHBOARD_FOUNDRY_URL` (its own Foundry port), so the initiative ribbon shows portraits there like on the Pi and in Plan B, not only initials.
- **use-item with targets works on Foundry 14:** `use-item` with named targets called `game.user.updateTokenTargets`, which Foundry 14 (14.368 and 14.369) does not have, so the call failed before the item was used. Targets are now set through `canvas.tokens.setTargets`. If the canvas is not ready, shows another scene than the active one, or Foundry refuses, the item is still used, the targets are left alone, and the answer says "targets not set" instead of claiming a target.
- **Screenshot baselines no longer get lost in the workflow:** the "Collect the changed and new PNGs" step of `visual-baselines.yml` ran under `sh`, where `read -d` fails without failing the step, so the artifact held no PNGs while six had changed. It now runs under bash, fails on a mismatch, and writes a `png-count.txt` marker. `npm run visual:baselines` fails loudly when the marker says N PNGs but the artifact holds fewer, and writes nothing in that case.

### Tooling (CI failure review fixes 3 to 8)

- **Pre-push check:** `git push` now runs the lint and em-dash ratchets and the typecheck first
  (skipped when `npm run green` passed on the same commit), so a +1 warning is refused locally.
- **Merge gate verdict:** `lane:merge --wait-ci` always ends with one `wait-ci ended` line with the
  exit code and the reason, also after a killed relaunched copy or an unexpected error.
- **Visual Docker runs:** the node_modules volumes are per worktree, and a stopped Docker Desktop
  gets a plain message.
- **Tool-set budgets:** the drift check prints each set's headroom and warns under 500 characters.

### Internal

- **Neutral names in tests and comments:** test fixtures and code comments in `packages/` no longer use Curse of Strahd plot or NPC names (Strahd, Ireena, Ismark, Rahadin, Barovia, Vallaki and the like); they use neutral made-up ones. The live features that match the real campaign content are untouched: the Tarokka reading, the secret-term check, the Veil theme, the book index, player visibility, the pre-flight scan, the mirror notes' Tarokka cross, the combat button text and the world id `curse-of-strahd`. Wire identifiers are unchanged.

### Module

- **Creature index upload message is less certain:** the save-failure error now says Foundry
  refused the upload and gives the replaced-session clue only as a hint when the console says
  "does not have permission", since a refusal can also come from missing upload permission or a
  full disk.
- **Creature index save failure explains itself:** when Foundry refuses the index upload (a
  replaced browser session, `User [] does not have permission to upload files`), the error now
  says so and suggests reloading the world. Found on the test servers, where joining two servers on
  the same host name in one browser shares the session cookie.
- **Ability checks show pass or fail:** a roll made from a `request-ability-check` card with a DC carries the DC, so the Live Feed says "vs DC 15: failure". On a public request the player page gets it too (the card already showed the DC to everyone); a private one stays GM-only.
- **Live Feed damage line:** a hit that takes a character to 0 HP reads "took 9 damage (HP 9 to 0)". dnd5e 6 adds Unconscious or Dead at 0 HP only in combat and only when its "Auto-apply downed" world setting asks for it (default off); our damage path goes through a normal HP update, so that setting applies to it too.
- **Roll requests are session events:** `request-player-rolls`, `request-ability-check` and `request-attack-roll` log a `roll-request` event (GM only; the /player feed never shows it). A private roll's event records who it was whispered to.
- **`plan-combat-change` start action:** Claude can start a fight too (`action: "start"`, optional
  `tokenIds`; by default the player characters and Hostile tokens). The combat is created already
  begun, and the session log still gets its "Combat started" line.
- `get-targets` also returns `selected`, the tokens selected on the canvas, in the same shape as
  `targets`. It also reads the targets of the other active GMs when the bridge user has none, so it
  works when the bridge runs in another GM's browser showing the same scene (Foundry only syncs
  targets then); `selected` is local to the bridge's browser
  and only reflects the GM when the bridge runs in the GM's own.
- **GM windows are on by default:** the world switch "AI Tool: GM windows" now starts ticked, so a new world gets the Combat, Party, Session, Scene and Loot buttons without a trip to the settings (W52). A world where the module settings were ever saved keeps the switch as it was (Foundry stores every setting on save); tick it once there.
- **Lint cleanup in the compendium search:** `data-access/compendium.ts` and `data-access/types.ts` carry real types for creature filters, search hits and compendium documents instead of `any` (194 lint warnings gone). Types only; search results are unchanged.
- **Lint cleanup in the module's query layer:** `queries.ts` and `data-access.ts` no longer use `any` (259 lint warnings gone). Types only; the bridge handlers behave as before.
- **Lint zero, last warnings:** the remaining ESLint warnings in the module, the dashboard and the Discord bot are cleared with types and narrowing. One side effect: campaign progress toggles now ignore a malformed saved status flag instead of failing.
- **Lint cleanup in the scene plans:** `scene-plan.ts` and `scene-plan-geometry.ts` use typed scene, token and note shapes instead of `any` (115 lint warnings gone). Types only; the plans are unchanged.
- **Module reference pages, batch B:** verified pages for Monk's TokenBar (drop: its saves bypass the play log), Combat Spell Timer (drop, optional; it also sends an install ping), DAE (optional) and Monk's Combat Details (keep), in `.claude/skills/foundry-modules/references/`.
- **Module reference pages for the nine Strahd-list modules that had none:** Carousel Combat Tracker,
  5e Resource trackers, Monk's Common Display, Monk's Little Details, Universal Battlemap Importer,
  Dice Tray, GM Vision, Health Estimate and Nice more Dice, each tried on Foundry 14.369 with
  dnd5e 6.0.6 (`.claude/skills/foundry-modules/`). The skill index now shows each module's version and
  lists a one-line verdict for the 17 modules that were switched off in the old Frostmaiden world.
- **Four conflicts between the pages and the walkthrough settled by a live check:** Calendaria is
  keep, Monk's Player Settings is keep (its player drop-down works; the first check opened the wrong
  window), Automated Animations stays optional (the null `id` error did not reproduce on 8.0.1),
  and the DDB Importer page now says it is in the `modules-all` kit profile.
- **`scripts/modules/strahd-modules.json` carries a `verdict` per module,** the same word as the page.
- **Party roll bar and combat lows (#612, #608):** the "roll requests are off" hint now only says to turn on Allow Write Operations. The GM windows guide says a bare typed roll fills a waiting row and to wait a moment between an AI damage change and a turn or initiative change. A test now checks that Next turn, set initiative and roll NPC initiative each end the AI change group.
- **NPC turn review lows (PR #464):** two tokens of one linked actor hit in one plan now give one hit point change instead of two that overwrite each other; a plan with more than one legendary action is refused (one at a time, at the end of another creature's turn); a normal attack planned on another creature's turn gets a note; the `damageWith` hints and the `results` description ask for one entry per `damageByType` entry; tests for activities, the per-type damage sum and the old-module guards.
- **NPC turn small fixes (#468 review lows):** the off-turn note appears only for creatures that have legendary actions and now also names reactions; the refusal for several legendary actions says an area action is planned against one target and the other targets go in `results`; a damage line that merges two tokens of one actor names the second token.
- **Party place packs small tokens together:** on a scene where `place` makes tokens smaller than a square (for example 0.25 squares on a 40 ft map), the party now stands close together around the spot instead of one token per square. The placed tokens also get their `depth` set next to width and height, like fit-scale.
- **Roll requests in Foundry's Party window:** the Party window has the same one-click bar as the dashboard: pick an ability check, saving throw or skill (with an optional DC, advantage and Public), then press Ask on one character, or "Group save" / "Ask everyone" for the whole party. Each answer lists under the bar per character as the roll comes in (the total, and passes or fails against the DC). It uses the same roll request as the AI tool, so every roll lands in the play log, recap, stats and Live Feed. Needs "Allow Write Operations"; without it the buttons are disabled with the reason.
- **Fixes:** a roll request to "Mira" now goes to the character Mira before a player whose name only contains "Mira" (Miranda).
- **Latest recap button for players:** the Journal sidebar has a "Latest recap" button for everyone. It opens the newest session recap the GM has revealed, or says "No recap yet" when none is. It only reads pages the player can already see and writes nothing.
- **Combat snapshot carries the token image and uuid:** `get-combat-state` combatants now include
  `img` (a Foundry path) and `tokenUuid`. `open-in-foundry` takes an optional `pan: true` with a
  token uuid to pan the GM's view to it instead of opening its sheet.
- **Roll request events name the player:** the `roll-request` session event now carries
  `details.targetUserId`, so the dashboard can tell who still owes a roll (older modules fall back
  to the whisper list for a private request).

### Dashboard

- **The Tool runner says what it is waiting for:** a change that waits on Foundry (up to 4 minutes) greys out Run in every tool's form, so a Damage / Heal form opened for another target looked dead. The form now shows "Waiting for plan-actor-change damage to finish", and Enter says the same in a toast (David's test, `david-damage-form-stuck`).
- **Danni's picks are the defaults (2026-10-30):** the During screen starts on the Auto layout (the layout is counted as picked, so the "try the layouts" card stays away), the Combat buttons start on, and players no longer see a health band on enemies (`PLAYER_SHOW_ENEMY_HP_BANDS` now defaults to false; set it to true to bring the bands back). A world that already saved its own choices keeps them.
- **Quick Undo checked:** undoing a normal HP or condition change already needs no "I understand" tick; it only shows for undoing a created or deleted thing and for undo-all rewinds. No change needed.
- **End combat from the Combat Tracker:** the strip has an End combat button (needs Combat buttons and GM
  Actions). It opens the Tool runner on the new `plan-combat-change` tool; you confirm the plan, the
  fight is removed from the tracker, and Recent Changes has Undo, which brings the fight back with its
  round, turn and initiative. David missed this in his GM test (david-end-combat).
- **Recent Changes, Everyone tab, updates by itself:** a token moved in Foundry shows within a few seconds, without the refresh button.
- **Roll requests from the Tool Runner:** the roll tools no longer ask for `userConfirmedVisibility`; the Public tick on the form is the pick. Claude still has to ask first.
- **Live Feed says who is down:** a PC or NPC dropping to 0 HP now reads "Akra is down: 0 HP, unconscious, death saves begin" (NPC: "Goblin is down (0 HP)") under a "down" chip, whatever caused it. The player page keeps its own wording.
- **Live Feed keeps going:** the feed no longer depends on one time cursor alone. Every few polls it reads the newest events again and passes on the ones it has not shown, and a cursor that is ahead of Foundry's clock is dropped, so an event stamped behind the cursor cannot hide the feed after a session ends and starts again.
- **During layouts are easier to find:** the During bar has a **Try layouts** button that starts the layout trial (with the sample fight), so you no longer have to find it in the Advanced menu. The line for Auto now says that it looks like Cards until a fight starts.
- **Private rolls in the Live Feed:** a whispered or blind roll reads "private roll" on its chip (it said `gm-roll`), and a roll request shows as its own "roll request" line ("Private roll request to Alice: ...").
- **Your private rolls on /me:** a player's own page lists the private rolls asked of them and their results (only the line they may read: no DC or outcome unless dnd5e shows them). Nothing from other players, blind rolls, the GM's own rolls or public requests.
- **Start combat with a token picker:** with no fight running and GM Actions on, the Combat Tracker
  offers Start combat. It lists every token on the scene, with the player characters and Hostile
  tokens ticked and Neutral and Friendly ones not (Foundry's token disposition); you change the ticks
  and start. The fight is created at round 1 and logged in Recent Changes with Undo. The tracker
  card still shows with no fight only in the Full view; in every other During layout a small Start
  combat button on the During bar opens the same picker (david-start-combat-picker).
- **One start button:** the Pre-flight button that switched on the write switches is now called **Turn on for tonight** (it was "Ready for session"), so **Start session** in the header is the only start button. The banner about the old dashboard now says what is missing (the Features cards, the status lights and the AI commentary) and where to find it.
- **End session reaches every open dashboard:** starting or ending the session from one dashboard window now moves the other open windows too (Before, During, After) at once, instead of up to a minute later.
- **Auto now says what it shows:** the note beside the During layout switch is a pill that reads "Auto is showing Cards now, because no fight is running" or "Auto is showing Combat now", and it is tinted while the combat view is up, so Auto no longer looks the same as Cards with no fight.
- **Start combat picker on the During bar:** it no longer reopens by itself after a fight began or ended while it was open, takes keyboard focus when it opens, and hands focus back to the button when it is cancelled.
- **Use Foundry targets:** the combat strip has a "Use Foundry targets" button that picks the
  combatants you have targeted (or, with none targeted, selected) in Foundry, so Damage / Heal and
  "Ask picked" follow them. Token and actor fields in the Tool runner (group saves, roll requests)
  have the same button beside Pick.
- **Handout queue reorder is one write:** the up and down arrows on the Handouts drawer now use a
  new `move` action on `plan-page-reveal` (with `position`), so a failed move leaves the queue as it
  was instead of possibly dropping pages. Keyboard focus stays on the moved row's arrow.
- **Handouts: move queued pages up and down:** the queue on the Handouts card now has up and down buttons, so the GM sets which page "Reveal next" shows first. Reveal next and Remove are unchanged; the order is kept by the bridge, so it survives a reload and Claude sees the same order.
- **Showing a handout is one question:** a page reveal is an ordinary change with an Undo, no
  longer a destructive one. The window asks `Show "<title>" to <players>?` in one line, with a
  **Show page to players** button and no tick box.
- **A refusal can turn the switch on:** when a change is refused because one of the session
  switches is off (the GM Actions gate still opens Pre-flight), the warning toast has a **Turn on (switch name) and the rest for tonight**
  button (the same click as Turn on for tonight in Pre-flight, so it turns on all of them). Switches the
  dashboard does not control keep the named pointer to Foundry's settings.
- **One switch-off sentence:** the guarded-write refusals of the bridge and the dashboard take the
  "is switched off. In Foundry,
  open Game Settings..." wording from one shared constant; the module (which cannot import it in
  the browser) keeps a copy that a test checks against it.
- **Fewer requests at first load:** the floating panels (Paper sync, Tarokka, Tools, links, diagnostics, versions) now start downloading five seconds after the page appears, one per idle moment, instead of all at once. Two seconds in, the page has made 38 requests instead of 47 (10 script files instead of 18). A panel opened earlier loads when opened.
- **Tool Runner form (I-149):** parameter names are set in mono as identifiers, hint text uses the dim text token (clears two recorded contrast findings), fields have more room, and Run sits in a sticky footer with a reserved message slot. Tokens only, in `next.css`.
- **Start session is the only switch for live play:** it turns on GM Actions and every Turn on for tonight switch in one click, End session turns them off. The header's GM Actions button is now one line, "Live play on: all set" (or "Handouts is off: Turn on"), that opens the list of switches.
- **Controls stay when a switch is off:** Start combat, End combat, the Ask the party roll buttons and Reveal next render greyed out with a one-line reason and a Turn on button instead of disappearing.
- **The Combat buttons setting is gone:** the pick bar follows GM Actions and a running fight only.
- **Player page, scene look:** the header shows the scene's time of day and weather next to its
  name, for example "Village Square (Dusk, Rain)". Both come from the viewed scene's darkness and
  weather and use fixed labels only; a scene mood preset name or any other text never reaches the
  page.
- **Player page, "New" handouts:** a handout revealed after the current session started (or, between
  sessions, after the last one ended) carries a "New" mark.
- **Player page, enemy health:** the coarse enemy bands (healthy, bloodied, critical, down) are now on
  by default. Set `PLAYER_SHOW_ENEMY_HP_BANDS=false` to hide them.
- **Roll buttons on the player page:** a player with their `/me` link sees their open roll requests
  on `/player` as buttons. Pressing one makes the GM's Foundry client roll for their character
  (same formula, DC and whisper as clicking the chat button) and marks the request done. Only the
  player's own requests are listed, and the page only gets a button id and its text.
- **Player page: a "You" section (David's ideas 1, 2 and 4):** a player who has opened their own `/me` link on the device sees, at the top of `/player`, "Your turn" or "You are up next" from the combat order, a small card for each of their characters (HP, conditions, concentration) with a link to the full sheet, and a concentration reminder (Constitution save, DC 10 or half the damage) when a character who is concentrating takes damage. The combat feed now carries the actor id of player characters only. Nothing is added for other players or for enemies.
- **Initiative ribbon (UI-07):** the Combat Tracker in the During view now has a ribbon above its rows: the creature up now large, the next two clear, the rest fading out, a Round marker where the order wraps, a Lair marker for a boss's lair action, HP bars and conditions (Concentrating first). It reads the same fight as the rows, writes nothing and has no motion with reduced motion on. The docs and the package README no longer list the Combat Tracker as old-dashboard-only.
- **Ask for a roll in one click:** the Party card has an "Ask for a roll" bar (check, save or skill, DC, private or public, advantage) with "Ask the whole party" and an "Ask roll" button on each member. The combat strip has the same bar with "Ask the party" and "Ask" plus the picked player character's name. The requests go through request-player-rolls, so they show on the player page and land in the play log. The last pick is remembered.
- **Simpler Damage / Heal:** the strip's Damage / Heal opens a small form with one amount field, a Damage or Heal toggle and damage type chips. One button, named for what it does ("Deal 8 fire damage to Goblin Archer and Ogre Brute in Foundry"), plans and applies in the same click, with Undo on the toast. Condition still opens the Tool runner.
- **Initiative ribbon: portraits and pan to token (UI-07):** each creature in the ribbon shows its
  token portrait (its initials when it has none or it does not load), and clicking it pans the GM's
  Foundry view to that token, switching scene first when needed. It only moves that GM's screen;
  nothing in the game changes. Portraits load from `DASHBOARD_FOUNDRY_URL` (the address your
  browser uses for Foundry); without it the ribbon shows initials.
- **Roll requests reach players at once, and the GM sees who has rolled:** a roll request sent from
  the dashboard is pushed over the player stream within a second (it used to wait for the 4 second
  poll and then the 8 second page refresh). The player page shows a banner naming the roll for each
  player it is for, also without the personal link (it still asks "Who are you?" first; the Roll
  button needs the link). The GM's roll bar shows the latest ask as "waiting for 2 of 4" with a
  line per player ("Brenna rolled 17"). The toast says "Sent" and a request has no Undo. The Player
  links card says each player pins their own link in Discord.
- **Tarokka card pickers show one deck:** in the Tool Runner, each card field of "Plan a Tarokka
  import" (tome, holy symbol, sunsword, ally, Strahd's location) lists only the deck that fits that
  position.
- **Who would notice (I-078):** a new read-only switch, "AI Tool: Who would notice" (off by default),
  adds a row to the Party drawer. Type a DC and every character shows a chip for passive Perception,
  Investigation and Insight, marked with a check or a cross. The scores are dnd5e's own, so
  conditions, advantage flags and exhaustion are already counted. GM only; `get-party` carries a
  new `passives` field per member, empty while the switch is off.

### Modules

- **Not Your Turn blocks players:** `scripts/modules/strahd-modules.json` records `BlockPlayer` and `BlockTrusted` as Autoblock (3) and `BlockAssistant` and `BlockGM` as Warning Only (1), so AI token moves are never blocked. The foundry-modules page says so. Applying it to the Pi world is a separate step.

### David's GM test fixes

- **Remove a condition:** when a remove finds nothing, the message lists the conditions the
  character has and says to name one, instead of only "no expired effects".
- **Advanced, Party and Handouts:** in a During layout that hides the card (Simple view has no
  Party), the menu now opens the drawer over the page instead of doing nothing.
- **Handouts drawer:** the empty queue says that only queued or revealed pages show and points to
  the Queue a page button; `create-quest-journal` results suggest queueing the new page.
- **GM guide:** the AI Tool group in Foundry's scene controls is the wand icon at the bottom of the
  left toolbar.

### Demo recorder

- **Maximum quality recordings:** the ffmpeg recorder captures at constant quality 10 with the
  slowest NVENC preset and no bitrate cap (4:4:4 on the gdigrab path), and `compose.mjs` encodes
  the final cuts with x264 at an average of 12 Mbps instead of NVENC at constant quality 21, which
  had left the GM videos near 4.7 Mbps (spec: 8 to 12).
- **Chapters without a title card:** a compose chapter with `"card": false` in the manifest goes into
  a cut with no title card (for an intro or outro shot), and `"clip": false` leaves it out of the
  per-chapter clip cuts.

### Setup

- **Claude Desktop connector updates in two scripts:** `scripts/desktop/build-connector.ps1` builds the
  connector from a git ref into its own `foundry-mcp-server-<sha>` folder next to the older ones (with a smoke
  check on the test port), and `scripts/desktop/repoint-connectors.ps1` points the five `foundry-mcp*` entries
  at it. The repoint shows a dry run first, backs the config up before it writes, can put the backup back, and
  never restarts Claude Desktop.

### D&D helper (I-152)

- **`get-level-up-options` (core, read-only):** for a character, and optionally one class, lists what the next class level grants (hit points, ability score improvement or feat, subclass, granted features, spell and cantrip counts, item and trait choices), which choices are still open, and any advancement from earlier levels that was never finished. Read from the class item's advancement data; it advises only and changes nothing.

### D&D helper (I-152; dnd-helper-skill)

- **D&D helper skill:** `npm run dnd-helper` builds `foundry-dnd-helper.zip`, a Claude skill for
  character creation (build card, Actor Studio steps, the ten level-1 snags as a checklist), sheet
  checks, level-up advice (advise only, the player clicks in Foundry), rules questions and a
  character plan note format. It works on the core connector and holds no book text. Project
  instructions for Claude Desktop are in `tools/dnd-helper/project-instructions.md`.

### Docs

- **Dashboard screenshots from the React page:** the pictures in the README and the dashboard
  reference (During with the initiative ribbon, the turn-order strip with Combat buttons on, the
  Tool Runner drawer, the destructive confirm window) and a new Before shot are retaken on Foundry 14;
  the join-page picture on the player docs shows the user list. The demo video is unchanged.
- **Docs sweep (docs-sweep):** README, `docs/gm`, `docs/player` and `docs/reference` checked against
  main. The GM guides now describe the home server (Orange Pi) setup, with the one-PC setup as the
  admin's own PC and Plan B. The dashboard guide covers Start combat and End combat, the Theme
  picker, After a paper night, the four `/me` views, handout order arrows and the player page's roll
  buttons; the Combat strip's Damage / Heal and Condition buttons are described as opening the Tool
  Runner for a confirm. The README and reference page no longer say "planned" for the Cloudflare
  route, list the ribbon and the real switch defaults, and `COGM-DASHBOARD.md` lost its em dashes.
  Player docs gain the roll buttons and the roll-request record.
- **Training world switch:** `docs/dev/PI-SETUP.md` now says who switches Foundry to the Frostmaiden
  training world (Claude, on the user's request, after a snapshot) and how (stage 11 with `LAUNCH`),
  and that Foundry goes back to `curse-of-strahd` after the call. A failed switch back leaves Foundry on the training world, so it is
  repeated until it works.
- **Death guide:** `docs/gm/death-and-new-characters.md` quotes the Live Feed line and the players'
  page line separately, for going down and for getting back up.
- **First hour and before-session pages:** "Your first hour as GM" now points at our own Foundry
  basics pages instead of Foundry's knowledge base (kept as a pointer for going deeper), and the
  before-session checklist has a line to check the GM windows are on.
- **Foundry UI reference:** the `foundry-core-ui` skill now says where Start Combat, Show Players
  (the three-dot menu in v14) and the scene navigation tabs really are.
- **Picture script:** `scripts/demo/foundry-basics.mjs` honours `DEMO_WORLD_ID` through
  `demoWorld()`.
- **Our own Foundry basics pages:** `docs/foundry/` explains Foundry itself for a new GM (screen
  tour, glossary, worlds and joining, users and permissions, scenes, actors, tokens, journals, chat
  and dice, combat, layers/walls/lighting, measuring and templates, compendiums, modules,
  playlists), written from the verified Foundry 14 UI and checked live. They replace the links to
  Foundry's own knowledge base, whose pictures predate Foundry 14.
- **Re-runnable pictures:** `npm run docs:foundry-images` (`scripts/demo/foundry-basics.mjs`) makes
  every screenshot and short MP4 loop in `docs/images/foundry/` from the demo world on a test
  server (`FOUNDRY_TEST_SERVER=B` picks server B; the demo scripts' `testEnv()` now honours it).
- **GM coach brought up to date:** the coach skill's page table now covers every GM and player page
  (dashboard, GM windows, feature switches, Asking Claude, runbook, TV viewer and more). It knows it
  cannot see the game, explains plan, confirm and undo, and gives the game night runbook first.
  The coach guide says what the coach can and cannot do and that a built zip is a copy from its
  build day.
- **The GM windows (guide for the GM):** a new page, `docs/gm/gm-windows.md`,
  with pictures: how to switch them on, where the buttons are and what each window is for. Listed
  in the GM guides index and in the feature list.
- **GM guide:** `docs/gm/gm-windows.md` gets a Loot section and new pictures.
- **Guides checked against main:** every GM and player guide on the wiki was read against the code
  and the Foundry 14 client. The player page section follows I-111 (live and between-session
  order, recap and quests boxes, enemy health words, Paper night view), the Obsidian pages name the
  quest import and the prep-note commands, the Features and Asking Claude pages list every switch,
  and the Settings path reads "Settings tab, Game Settings" as in Foundry 14. The after-session
  steps put Undo before End session, which switches the write switches off.
- **Guides design, part 2:** the dashboard's help panel now also shows the Foundry basics (`docs/foundry`, page keys `foundry-<name>`, "Open on the wiki" points into `/foundry/`; the Docker image copies the folder), and renders `:::note`, `:::tip` and `:::caution` blocks as callout boxes. On the wiki, a time at the end of a heading ("(15 minutes)") shows as a chip, the start page links First 15 minutes, and a link written inside inline code is left as an example.
- **GM guides, points from the first test with Danni and David:** the Features page says what "AI Tool"
  means (the module, the dashboard and the GM windows) and where all the switches are in Game
  Settings; the cookbook has "Start and end a fight" for Foundry and for the dashboard, with the
  note that the combat buttons need GM Actions; Troubleshooting has a row for a creature that always
  rolls with advantage or disadvantage under Automated Conditions 5e.
- **Help and wiki build checks:** the help builder fails when a gm page and a foundry page map to the same page key, and has a unit test for cross-folder links, broken links and callouts. Links inside double-backtick code spans are now left alone in the wiki staging, as in the help.
- **The wiki moves to Astro Starlight:** the public wiki is built with Astro Starlight instead of MkDocs Material (which is in maintenance mode). Same pages and the same `/gm/` and `/gm/<page>/` addresses; the links validator still fails the build on a broken link or anchor, and Python is gone from the wiki workflow. The pages are the "field guide" look (bone and wine palette, serif headings, a sidebar grouped as Start here, Game night, The tool, Your campaign, When it breaks, For players), with dark mode. `docs/foundry/` is added to the wiki stage, and a clip written as `![text](clip.mp4)` plays in the page.
- **UX review list (I-149):** `docs/dev/UX-REVIEW-LIST.md` is a short checklist for dashboard and player-page changes, named in the lane review step.
- **Player join guide:** the three missing pictures are in (the code page, the code email with the digits blurred, and the two windows that open on the first join), with a note that the two windows overlap.
- **Module reference skill (batch A):** `.claude/skills/foundry-modules/` holds one verified page per
  module (what it does, where its UI is, the settings we use, how it touches the AI Tool, Foundry 14
  and dnd5e 6 gotchas, a keep or drop verdict and a line for Danni's guides) for Actor Studio,
  ddb-importer, the Player's Handbook, Token Action HUD (core and 5e), Dice So Nice, Not Your Turn,
  Automated Conditions 5e, Monk's Player Settings, Tokenizer and tarokka-reading.
- **Quest pages for the GM:** three optional pages turn the longest checklists into stages with
  times and tick boxes: Quest: your first hour, Quest: prepare session 0 and Quest: before a
  session. Each source page has a "Do this as a quest" box that opens its quest page; the pages
  are in the wiki sidebar next to their parents and in the dashboard help.

### Module (I-134; gm-windows-g0)

- **GM windows, ready for G0:** turning the "GM windows" switch off now closes every open window
  (before, an open Combat window went blank and the others kept showing stale numbers; the Session
  window kept polling the bridge). The four windows open side by side instead of stacked on one
  spot. The switch is named and explained for all four windows ("AI Tool: GM windows (Combat,
  Party, Session, Scene)"); the Scene window says "Dusk, darkness 40%" instead of "Dusk (40%)"; a
  Session window says "The AI Tool is not connected right now" with a next step instead of
  "Is the Assistant GM browser running?"; a
  tag in a window column (Global light, Defeated, Hidden) keeps its own width.

### Module (I-134; gm-windows-loot)

- **A Loot window, behind the "GM windows" switch (off by default):** a fifth button in the AI Tool
  group opens what the party carries in treasure: per player character the coins (and what they come
  to in gold) and the items whose Loot Type is Art Object, Gemstone, Treasure or Trade Good, with a
  party total. Read from Foundry's own data on the GM client and redrawn when coins or items change;
  nothing goes through the bridge, so no new bridge handler or wire change. The switch is now called
  "AI Tool: GM windows" (the key `gmWindows` is unchanged) and its hint lists all five windows.

### Guides

- **First 15 minutes:** a new GM page, the one page to read first, with four small steps, what to
  ignore for now and where to go next. It is first in "Start here" on the wiki and linked first
  from the GM guides index.
- **Characters start at level 3:** the player guide "Make your character" now builds a level-1 character and levels it up twice to level 3 (subclass picked at the level-up), with the live snags found on the test server: the Level Up button needs Milestone Levelling or the XP, Take Average before Next, and the second Complete that adds the subclass. The D&D helper's project instructions, build card, sheet check, plan note and level-up page say level 3 too.

### Development

- **Local checks with many lanes:** `npm run green` takes the heavy-check lock once per run and
  keeps it to its last heavy step, instead of queueing again for every step (with ten lanes a
  5-minute green took 30 to 40 minutes). Waiters are served in arrival order; the merge gate's
  drift check and the pre-push hook go first. The slot count comes from
  `~/.foundry-ai-tool/heavy-lock.json` (`HEAVY_LOCK_SLOTS` still wins), read on every poll, so a
  change applies with no restart; a second or third run starts only while enough RAM is free.
  `node scripts/heavy-lock.mjs status` shows the settings, the holders and who waits.
- **Merges wait once:** the merge gate holds one high-priority slot for its whole drift check, so
  the guards inside no longer queue behind greens one by one. A slot left by a killed run is free
  again after 20 minutes without a beat (was an hour); a hold through `heavy-lock.mjs run` beats
  every minute.
- **No second check on push:** green records the tree it passed on, uncommitted edits included, and
  the pre-push hook skips its checks when every pushed commit has that tree.
- **Parallel greens and e2e:** two greens never run the dashboard e2e step at the same time (it
  shares a state folder), and green gives it a free port (`E2E_PORT`), so a run on the default
  port elsewhere cannot fail it.
- **Green timings:** each run writes `timings.json` (step times, lock wait) next to its logs, and
  two greens started in the same second no longer share one log folder.
- **Lanes pick the reviewer with the merge gate:** the `lane` skill now has lanes run the gate's
  `--dry-run` before the first review and use Opus whenever the gate says the PR is risky, so a
  Sonnet review on a risky PR is no longer wasted.

### MCP server (I-001)

- **`wait-for-game-event` (Play set):** Claude can wait for the next game event of a kind (combat
  turn, scene change, roll, damage, condition applied or removed and the other session event types; an unknown type is refused with the list of known ones) instead of polling
  `get-recent-events` in a loop. It returns as soon as the event pump logs a match, or empty after
  25 seconds (at most 45), and hands back a `latestTimestamp` to pass as `sinceTimestamp` so nothing
  between two calls is lost. It sleeps on the existing event pumps and never queries Foundry, so it
  adds no load; at most four waits run at once, and a wait ends when its connection closes.

### Obsidian (I-052 O5)

- **Keep a prep note from Claude:** the companion plugin gets "Toggle: Claude may read this prep note", which sets `ai_context` to false or true on the open prep note.
- **Prep notes stay private:** a test now checks that a note with `ai_context: false`, a mirror note, a sync-conflict copy and a prep template never reach what Claude reads.

### Obsidian (I-052 O6)

- **Quest import from Obsidian:** a quest note in your `Prep` folder (`type: quest-prep`, empty `fvtt_uuid`) becomes a GM-only quest journal in Foundry. In Obsidian run "Import this quest prep note into Foundry", then confirm the plan in the dashboard. It is off until you switch on "AI Tool: Obsidian import (writes)" in the module settings, and Undo removes the journal. It is not offered to Claude as a tool (the plugin starts it through the dashboard), so the tool sets and their sizes are unchanged. Planning writes nothing to Foundry; the journal lands in the top level of the Journal tab. Importing the same note twice is refused until you undo the first or delete the journal.

### Dashboard (I-098)

- **The dashboard's JavaScript is gzipped:** the hashed files under `/next/assets/` are sent
  compressed to a browser that accepts it (the first load drops from about 456 KB to 145 KB of
  JavaScript on the wire, compressed once per file and kept in memory). The event stream and
  everything else are untouched.
- **Smaller refreshes:** `/api/state` and the stylesheets of the old pages (`styles.css`, 56 KB
  here) go out gzipped to a browser that accepts it; the page headers of the player and `/open`
  pages are unchanged.
- **Lighter page load:** the pre-flight check that runs by itself when Foundry connects now waits
  two seconds, so the panels' own first reads get the bridge first. The dashboard also remembers
  the play stats and the scene list for five seconds (two windows or a quick reload share one
  bridge call); any change through the dashboard or new game event clears that memory, and Recent
  Changes, Handouts, the Prep digest and combat are never remembered.

### Module (I-106)

- **Advantage or disadvantage on rolls:** `request-player-rolls`, `request-ability-check`,
  `request-attack-roll` and `roll-npc-check` take an optional `advantage` (`advantage` or
  `disadvantage`). It goes into dnd5e's own roll, so it combines with the roller's conditions
  (advantage against a poisoned roller comes out normal). Left out, dnd5e decides as before. The
  request card names a chosen mode.
- **NPC rolls use dnd5e:** `roll-npc-check` now rolls through dnd5e, so an NPC's conditions (poisoned,
  prone) apply, and the reply carries `mode` (advantage, disadvantage or normal).

### Player page (I-111 follow-ups)

- **Quest titles:** a quest page named "Quest Details" now shows the quest's own title (read from the page heading) in the Quests card, so two quests no longer look the same.
- **Session post wording:** the Discord post at the end of a session says the recap shows up on the player page once it is written, instead of promising it is there already. `docs/dev/PI-SETUP.md` warns to post a link with `?token=` only in a players-only channel.

### Player page and Discord (I-111)

- **The player page follows the session:** during a session `/player` shows the combat order, the session feed and the handouts first; between sessions it leads with the last recap, the handouts and the quests the party knows. A link to your own character sheet sits at the top between sessions and at the bottom during one. The player state carries a new `session` flag (open or not, and when the last session ended) and nothing else of the session marker; the canary tests cover it.
- **Discord post when a session ends (off by default):** set `DISCORD_SESSION_POST_CHANNEL_ID` in the bot settings and the bot posts a link to the player page in that channel when a session ends. `FOUNDRY_AI_PLAYER_PAGE_URL` (required, the link players can open) says which link it posts; `FOUNDRY_AI_DASHBOARD_URL` (default `http://127.0.0.1:3100`) and `FOUNDRY_AI_PLAYER_TOKEN` say where and how it reads the session.

### Docs (I-116 follow-ups)

- **Make your character:** the player guide now names the Actor Studio workarounds found in the
  I-116 check: equip armour, shield and weapons on the Inventory tab (AC reads too low until you
  do), pick Amulet, Emblem or Reliquary for a holy symbol, press Enter in the spell browser, reset
  the spellcasting ability on a second Magic Initiate step, set Size to Medium, watch "Chosen x of
  y" before Next, and reload (F5) plus ask the GM to delete the half-made character when Actor
  Studio says it is busy.
- **Prepare session 0:** says plainly that the admin's script only sets who may create characters,
  equipment selection and the equipment pack. Spell selection and the other pack rows are the GM's
  to set, and the table now shows which is which.

### Rules check (I-126)

- **2014 vs 2024 differences:** `check-action` adds a short note, in our own words, when the action is one the two rule sets handle differently (Counterspell, Grapple, Shove, Hide), and says which rules the item or creature follows. It never changes the verdict. Still off until "AI Tool: Rules check" is switched on.

### Obsidian (I-139)

- **A start page for the GM vault:** the Campaign Home is now written in plain words and sorted by
  what the GM is doing (before, during and after a session, the campaign, the play log, rules
  lookups, help), with links and live tables to NPCs, scenes, quests, story items and session
  notes. It is still created once and never rewritten after an edit; an untouched older Home
  upgrades to it on the next export.
- **Player vault Home:** opens with a short "Start here" paragraph in plain words (character,
  recaps, handouts, session log); player-safe text only.

### NPC turn assistant (I-125; lows from the PR #456 review)

- **A creature's square costs one more, as in dnd5e:** a creature inside a core movement-cost region
  now adds a square on top of the region's cost (2x makes 3x); only dnd5e's own Difficult Terrain
  already counts as that square.
- **Creatures at another height are left out:** a creature outside the NPC's elevation band (one grid
  distance) neither blocks nor slows, and a token with no actor is no creature. The drawn map and the
  scene-data fallback now agree.
- **The plan note says the real rules:** "a creature of another disposition (neutral too) blocks
  unless ..."; "creatures do not block" when dnd5e movement automation is not full; and, when the map
  is drawn, that tokens selected in Foundry are ignored.

### Module (lows from the PR #455 review)

- **User-create check is stricter:** a created User may carry a `permissions` entry only when its
  value is exactly `false`, so Foundry's serialized operator objects cannot get through.

### Obsidian (lows from the PR #445 review)

- **Redo without a Recap page:** when an undone then redone notes journal comes back without its Recap
  page, the put is restored without queuing the Recap and the notes show an error naming the missing
  page, instead of dropping the put.

### Tooling (I-138)

- **MCP modern-client probe test:** a test starts the built stdio server and sends it what an MCP 2026-07-28 client would (`server/discover`, `tools/list` and `tools/call` with `_meta` and no `initialize`, `initialize` asking for the new version), next to the normal handshake. It checks nothing crashes or hangs and that `tools/list` keeps the same order on repeated calls. It pins what the connectors do today, so the later move to the new protocol starts from facts.

### MCP server (I-138)

- **MCP SDK 1.32.2:** the five connectors run on `@modelcontextprotocol/sdk` 1.32.2 (was 1.29.0 in the lockfile), and the range in `packages/mcp-server/package.json` is now `^1.32.2` instead of `^1.10.0`. No behaviour change for our tools; it keeps us on the v1 line's latest fixes until we move to the MCP 2026-07-28 protocol revision.

### Module guides (batch C)

- **Eleven module reference pages** under `.claude/skills/foundry-modules/references/`: Calendaria, Travel Pace, Share Media, 3DS:ATLAS, the Racooze map library and free battlemaps, Automated Animations, and the light pages for Sequencer, socketlib, libWrapper and the free JB2A set. Each says what the module does, where its UI is, the settings that matter, how it meets the AI Tool, the Foundry 14 gotchas and a keep or drop verdict.
- **Kit scenario `module-animations-calendar`** (full size): when the modules are on in a kit world, an attack roll with a target plays an Automated Animations effect, and moving world time fires Calendaria's day hooks without writing journals. It skips when the modules are off.

### Module notes (module-learn-e)

- **Batch E of the module reference:** Item Piles (with its dnd5e companion), Tidy 5e Sheets, Quick Insert, Find the Culprit, FXMaster, Token Magic FX, FX Bus, Theatre Inserts and Polyglot each have a page under `.claude/skills/foundry-modules/references/`, tried on test server B with a keep, optional or drop verdict for the GM. Findings that matter: Quick Insert lists hidden actor names to players unless "GMs only" is on, Item Piles pile actors show up in `list-characters`, Theatre lines reach our chat log with no speaker, and Polyglot keeps the real text readable to anything that republishes chat.

### Tooling (I-117; Backlog module-rehearsal-lows, ac5e-kit-scenario)

- **Module rehearsal fixes:** `run` on server A refuses to start the live steps unless you hold the lock, the report now lists the module errors the kit's `module-load` scenario saw (known and new), `archive` refuses a report whose package versions no longer match the server, `unpackZip` refuses a zip entry that climbs out with `../`, the round-trip test uses a real zip, and the expected-findings caps and the legacy-syntax match in the `modules-all` profile are tuned against a real run.
- **Kit scenario `module-ac5e-roll-mode`:** poisons a hero and a monster and compares the roll mode of `request-ability-check`, `request-attack-roll` and `roll-saving-throws` with the same creatures unpoisoned (full size, modules-all profile; skips without Automated Conditions 5e). Finding: `roll-saving-throws` gets disadvantage from the module (measured); the two request buttons post a plain `1d20` formula and, from reading the code, roll it outside dnd5e's hooks, so a poisoned player's button roll would have none (the scenario does not click the button).

### Tooling (I-117; D-128)

- **Module update rehearsal:** `node scripts/modules/rehearse.mjs` lists modules, dnd5e and Foundry with a newer version, stages and installs them on a stopped test server, runs the load check, the kit (new `modules-all` profile from the Strahd list), `live:roundtrip` and `live:sweep`, and writes a report with known upstream findings kept apart from new ones. Passing versions go into a PC archive (zip, manifest, sha256) with a pinned list; licensed packages are archived but never in the repo. See `docs/dev/MODULE-REHEARSAL.md`, which also has the Pi install-from-archive plan (not run).
- **Rehearsal install guards:** `install` also needs the test server's lock held by you (set `REHEARSE_LOCK_SESSION` to your session id; a lock held by another session, or none, refuses), `run` needs it on server A before the live steps, `archive` needs a passing kit step from the same server and refuses a report whose package versions no longer match the server, a zip entry that climbs out with `../` is refused before unpacking, the report lists the module errors the kit's `module-load` scenario saw, downloads must stay on https after redirects and are written to a `.part` file first, and an installed zip must carry the package id it was staged for.

### Module guides (index)

- **Index rows for the module reference pages** in `.claude/skills/foundry-modules/SKILL.md`: the four batch B pages (Combat Spell Timer, DAE, Monk's Combat Details, Monk's TokenBar) and the eleven batch C pages that the index was missing. Every page in `references/` now has one row, and every row points to a page.

### Session notes (notes-review-lows, notes-status-line-polish)

- **Summary not reused after a rewrite:** the session summary is cached together with a digest of
  the scene notes it was written for, so a manual re-run after a raw scene was fixed writes a new
  summary instead of keeping the old one.
- **Unfinished notes say so:** `transcript.*.md` and `scenes.*.md` start with a notice, and
  `notes.json` has `complete: false`, while scenes are raw or missing or the summary is not written.
- **The card's pill names the state:** with no staged notes the After card says Done, Paused or
  Incomplete (as well as Failed, Published and Waiting) instead of "Waiting" for those states.
- **One default sessions folder:** the dashboard's pipeline route and the recorder bot take
  `Documents/FoundrySessions` from `shared/src/sessions-dir.ts` (the bot keeps an identical copy,
  checked by a test) and `voice-stack.ps1` from one function.
- **Tests:** `cli.main` exit codes 75 and 76 with `status.json`, the fallback counter restarting
  when a scene changes, a pause plus a fallback in one run, `auto.ps1`'s lock and `-KeepFresh`
  (a smoke test that runs the script on Windows), the pipeline route (GM only, before `/:id`,
  the `sessionsDir` option) and one e2e case per pill.

### NPC turn assistant (I-125, npc-turn-lows; still off by default)

- **Walls on the NPC's level:** the wall check uses the level and elevation of the NPC's token, not
  the level the GM is looking at. Foundry's own collision test gets that level, and the scene-data
  fallback leaves out walls that belong to other levels.
- **Who blocks follows dnd5e:** a creature of another disposition (neutral too) blocks unless it is
  two sizes apart, Tiny (modern rules), dead or unconscious, a non-creature or a hidden token; none
  blocks when the dnd5e movement automation is not "full". Walking through a creature's square costs one square more (allies too under the
  legacy rules; not at all when the creature ignores difficult terrain). When the map is drawn the
  plan asks dnd5e's own `isOccupiedGridSpaceBlocking` and `isOccupiedGridSpaceDifficult`.
- **Dash:** a Dash takes the action, so `plan-npc-turn` refuses attacks after a Dash unless `reason`
  names a bonus-action Dash (then the attack steps say so).
- **Previews say the token is placed:** the `plan-npc-turn` move step and the `plan-token-change`
  move preview now say the token is placed, not walked, and that Foundry's ruler does not count it
  (in a started combat it still shows the full speed). `plan-token-change` also warns when a wall or
  closed door lies between the old and the new square.
- **Multiattack text:** `&Reference[condition=prone]` and `&Reference[prone apply=false]` show as
  "prone", and `&mdash;`, `&rsquo;`, `&hellip;` and the other common named entities are decoded.

### NPC turn assistant (I-125, npc-turn-more; still off by default)

- **Multiattack:** `plan-npc-turn` takes `attacks` (an item and a target each, up to 10). Every
  attack is checked for reach, and a melee attack with a wall or closed door in between is refused.
  The context shows the text of the monster's Multiattack feature, so Claude can see how many
  attacks it gets.
- **Walls, doors and difficult terrain:** the move is found with a path search instead of a
  straight count. Walls and closed doors block (Foundry's own check when the map is drawn, the
  scene's wall data otherwise), hostile creatures cannot be walked through (allies can), and
  movement-cost regions multiply the cost of the squares they cover. The plan returns the path and
  what it costs.
- **Smarter targets:** each enemy shows whether it is concentrating, prone or at 0 hit points, the
  cheapest square to attack it from this turn, and a score with the reasons (lowest hit points,
  concentrating, prone for melee or ranged, bloodied, out of reach). The context names the
  suggested target.
- **Review lows from PR #414:** diagonals follow the world's `gridDiagonals` setting (alternating,
  exact, 1.5 and 2 included); hex and gridless scenes are refused; squares past the scene edge or in
  the padding are refused, by the whole footprint of a large token; tokens on other Foundry 14
  levels are left out as blockers and targets; a combat on another scene is not used; a speed kept
  in other units than the scene (metres, miles) is converted, or refused when it cannot be;
  `dash: true` plans twice the speed; a weapon keeps its normal range when its activity holds the
  long range; a familiar is refused as player-owned, not as a player character.
- **A planned token move is a placement:** Foundry 14 stops an `x`/`y` update at the first wall,
  and dnd5e stops it at a hostile creature, so a move planned round a wall was refused ("Foundry
  did not keep x, y") when applied. Guarded writes of a token's position (or size, elevation,
  level) now place the token with one teleport (`displace`) step, also in a rollback and in undo:
  walls and movement cost do not apply (the token can end up behind a wall), and no trap, teleport
  or pause region along a straight line fires (undo cannot take those back). Teleport Token and
  Change Level regions ignore such a move. This applies to every guarded token move,
  `plan-token-change` included. Found live on test server C.
- **dnd5e Difficult Terrain:** the path search also counts dnd5e's own Difficult Terrain region
  behavior (Spike Growth, Web): one extra step of cost, not stacked, skipped for creatures that
  ignore it. Regions on another level of the scene are left out.
- **Smaller fixes:** Multiattack text also loses `&Reference[...]`, unlabelled `@UUID[...]` and HTML
  entities; a Dash lists its attacks as "only with a bonus-action Dash"; a newer server says so when
  the Foundry module is too old to check `attacks` or `dash`.
- **Tool budget:** the play tool set budget in `tool-catalog.test.ts` is raised by 1,000
  characters for the new fields.

### NPC turn assistant (I-125, part 3)

- **Save-based actions and activities:** `plan-npc-turn` lists every activity of an NPC's items (attack, save, utility, legendary) and takes `activity` on an attack. A save-based action names the save to roll with `roll-saving-throws`, its DC, and what a success does to the damage.
- **Legendary actions:** planned on another creature's turn only, within the legendary actions left (refused on the NPC's own turn, or when the cost is more than what is left); a move taken as a legendary action covers at most half the speed. `use-npc-activity` takes `activity`, uses the activity (spending its legendary actions) and rolls its damage.
- **Roll first, then one plan:** after rolling, call `plan-npc-turn` again with the move and `results` (the damage each target takes, with `multiplier` 0.5 for half on a save). One guarded plan holds the move and every hit point change, so one confirm covers the turn and one undo puts it back. Damage goes through dnd5e's own rules, so resistance counts.
- Test for the creature-square note when the NPC ignores difficult terrain (PR #461 review).

### Obsidian (I-052 O7)

- **Roll numbers in the player stats note:** the play log now records each roll's visibility
  (public, gm, blind or self). "My stats" shows a character's rolls, attack critical hits and
  misses, natural 20s and 1s and best roll, counting public rolls only. Blind, GM and self rolls, and rolls
  recorded before this change, are never counted.
- **Player vault: My stats:** each player vault gets a `My stats.md` note with the campaign so far
  (sessions, time played, fights, rounds) and the numbers of the player's own characters (damage
  taken, healing, times down, spells, slots, coins, experience). Built from `get-play-stats`
  through an allowlist, so GM-only data never reaches it: no unfiltered roll numbers (only public
  rolls count, see the roll stats entry), no damage dealt, loot names,
  scene names, user names or other players' characters. The spoiler canary now plants a value in
  every excluded field and fails on any file kind it does not know in a vault.

### Obsidian (I-052; encounter blocks)

- **Encounter blocks as suggestions:** an `encounter` block (Initiative Tracker syntax) in a
  prep note (encounter-prep first, a session plan too) now shows in the prep digest's `prep.encounters` as a read-only suggested
  encounter (name, creatures, counts). Nothing is written; `ai_context: false`, templates and the
  note's other text stay out.

### Obsidian (lane D follow-ups, structure audit 2026-10-29)

- **No loose journals, scenes or NPCs:** a note that sits in no adventure folder in Foundry is
  linked from `AI Tool/Foundry/Without an adventure.md`, which links the campaign home. An unedited
  one is trashed again when nothing is left to list. It is not an adventure hub (no graph colour,
  not in Home's Adventures table).
- **Everyone notes in the graph:** each day note under `AI Tool/Everyone/` links the campaign home,
  so the days are no longer orphans.
- **`AI Tool/_status.md`:** the line about the Foundry mirror status is plain text until
  `AI Tool/Foundry/_status.md` exists, so it is not a dead link when the mirror is off.
- **Plugin:** the commands **Hide the Library in the graph** and **Show the Library in the graph**
  (and two buttons in the settings) add or remove one search term in the graph options. Off by
  default; the GM's own colour groups and search text stay.

### Dashboard (Paper nights B; paper-form)

- **After a paper night:** a new drawer in the dashboard (Advanced menu, and a card in After) for
  syncing the paper sheets back into Foundry. One card per player character, filled in from the
  sheet in Foundry; type what the player reads from the paper sheet (HP and temp HP, spell slots,
  hit dice, class resources and item uses, coins, exhaustion, conditions, inspiration, death
  saves, inventory quantities, and new items from the compendium picker). **Plan** builds one
  guarded `plan-paper-sync` plan for that character from the fields that changed; the confirm
  window lists what changes (removing an item asks for the second confirm), Apply writes it, and
  Recent Changes holds one Undo per character. A "Which night was this?" date can log the night as
  a paper session. Needs GM Actions and the "AI Tool: Paper sync (writes)" switch.

### Paper nights (paper-log)

- **Paper sessions in the play log:** `mark-play-session` takes `mode: "paper"` for a night played
  on paper, and with `date` (and `time`) marks a night after the fact. It works with Foundry
  closed, using the last world this bridge saw. `synced: true` marks a paper night as done.
- **Stats keep paper syncs out of the play numbers:** changes made by `plan-paper-sync` no longer
  count as damage, healing, slots or loot. A paper night shows a "Paper night: net change" block
  (per character: HP lost and regained, slots, resources, coins, XP, items gained and lost), in
  `get-play-stats`, the session note and the campaign stats; a late sync no longer opens a
  session of its own.
- **Recap and pre-flight:** the `session-recap` prompt handles a paper session (story from the
  session notes, sheet changes from the net block, no invented dice). The pre-flight play-session
  line warns about a paper night with no paper sync yet.

### MCP prompts (paper-photos)

- **Sync from sheet photos:** a new prompt, `paper-sync-photos` (play set), for a night played on
  paper. Attach a photo of each sheet and Claude reads the numbers, compares them with the
  character in Foundry, makes one `plan-paper-sync` plan per character and shows each plan with
  the sheet value next to the Foundry value. Every reading it was unsure of or could not read is
  marked CHECK and listed together before anything is applied. Plans are applied only after your
  yes and can be undone. It never changes XP, level, class or maximum hit points.

### Dashboard (paper-print)

- **Paper night print:** a fourth view on `/me`, "Paper night", is a sheet for a table that plays on
  paper. Each block shows the value as it was when the sheet was printed and a box to write the new
  one in: HP and temp HP, spell and pact slots, hit dice per class, class resources and item uses,
  coins, exhaustion, conditions, inspiration, death saves, and the inventory with a quantity column
  and empty lines. A carry-over strip at the end lists what gets read out when the night is synced.
  No XP. The other three views and their print are unchanged.
- **Print all party sheets:** a GM-only button in the Player links panel opens
  `/party-print.html`, every player character's paper-night sheet, two pages each, from the new
  GM-only route `GET /api/party-sheets`. Players still see only their own sheets.

### Paper nights (Paper nights A)

- **Sync a paper sheet back into Foundry:** the new Play tool `plan-paper-sync` takes the numbers on
  one paper character sheet and plans them as one change for that character, with the usual confirm
  and Undo. It covers hit points and temp HP, spell and pact slots, hit dice per class, class
  resources and item uses, the five coins, exhaustion, the exact set of conditions, inspiration,
  death saves (reset) and item quantities (a quantity of 0 removes the item and asks for the second
  confirm; a compendium uuid adds one). Every value is what the sheet says now, only changed fields
  become part of the plan, and a value above its maximum refuses the whole request. XP, level, class
  and max HP are never changed. It ships off: turn on "AI Tool: Paper sync (writes)" in Foundry's
  module settings. It never applies without confirming.

### Pi (PR #554 review lows and the first live run)

- **Stage 17 registers from the runner folder:** the first live run failed with `ldd: ./bin/libcoreclr.so: No such file or directory` because GitHub's `config.sh` checks its libraries relative to the current folder and the stage started it from the ssh login folder. It now starts inside the runner folder (`env -C`). A new ARM64 container scenario (`stage17-scenarios.sh`) runs the registration command from a folder the runner user cannot enter, and fails on the old script.
- **Stage 17 refuses nameservers that would open the Pi to the runner:** a nameserver in `/etc/resolv.conf` in `127.0.0.0/8` (a local resolver such as 127.0.0.53, which would have opened loopback), in `100.64.0.0/10` (Tailscale, which would have opened the Pi's Tailscale side) or at one of the Pi's own addresses (which would have opened the Pi itself) is no longer put on the runner's allow list. The stage stops before writing anything and names the address.
- **PI-SETUP, stage 17:** says that IPv6 is denied as a whole, that the `/etc/resolv.conf` nameservers are allowed along with the router, and that when the fence probe still connects the stage turns the gate timer off and stops (a failing control probe only stops the stage).

### Pi (stage 17, second live failure)

- **Stage 17 installs libicu when it is missing:** the second live run got past the folder fix and then failed to register because the Pi has no libicu, which GitHub's `config.sh` needs even with invariant globalization. The stage now installs the newest `libicuNN` package apt knows (`libicu72` on Debian 12) only when no libicu is in the library cache, says so, and removes nothing.
- **Stage 17 shows why registering failed:** `config.sh` reports on stdout, which the stage sent to `/dev/null`, so the error blamed an old token. The last lines of its output are now printed on failure, minus any line that could hold the token. The ARM64 container scenario now starts without ICU and fails on the old script.

### Orange Pi stage scripts (pi-stage-safety-2; follow-ups from PR #432)

- **Stage 3 puts the old Foundry back:** if it fails after stopping Foundry (the swap, or a new program that does
  not start), it restores `/opt/foundry.prev`, starts Foundry again and keeps the zip, so a failed run never leaves
  the Pi without a Foundry. Stage 2 puts the old Node back if the second rename fails.
- **The Assistant GM (and the Kit GM) is subtracted only once it has joined:** `require_quiet` looks for the
  browser's "joined world" line in the unit's current systemd run, so a browser that runs but has no world no longer
  hides a real player.
- **Token scripts check first:** `set-tunnel-token.sh`, `set-dashboard-access.sh` and `set-discord-token.sh` refuse,
  before asking for anything, while players are online or a recording runs. `FORCE=1` goes on;
  `set-discord-token.ps1 -Force` passes it through. The first two now need `lib.sh` copied next to them
  (Remote access, steps 8 and 10).
- **The nightly 04:30 backup waits for the players:** while anyone is online it does not stop Foundry, looks again
  every 30 minutes (six times), then skips the night with an ERROR line, but never two nights in a row (a tab left
  open all night cannot stop the backup for good). An unreadable status is looked at three times before it backs up.
  The unit's timeout is now 5 hours.
- **Tests:** failing-`mv` tests for stages 2 and 3, the nightly backup, the three token scripts and the ps1.
  `7-vault.sh` loses two unused variables.

### Pi setup (stage 14, system trial)

- **A new dnd5e version runs on the kit world first:** stage 14 (`14-system-trial.sh`) installs a pinned
  dnd5e release (the first is 6.0.6; the download must match its sha256 and fit the Pi's Foundry) and
  launches only `strahd-kit` on it, after keeping the old version and a copy of every world. `MODE=switch`
  then moves the campaign to the new version; `MODE=rollback` puts the old version back and resets
  `strahd-kit` from the copy. A world launched during the trial is not reset unless `RESTORE_MIGRATED=1`,
  and a rollback that stops halfway finishes on a second run. `MODE=status` shows where a trial stands.
  Nothing runs with people online (`FORCE=1` overrides), and a failed run puts back what ran before it.
  The trial and the switch wait for dnd5e's data migration in the Assistant GM browser when the new version
  asks for one, and a failed run launches a world again only on the version that world runs on. The copies'
  bytes are checked against the free space first, one run goes at a time, and every run is logged.
- **No other stage launches a world during a trial:** stages 5-check-world, 11 and 13 refuse to run while a
  trial is open, and stage 5's check world no longer replaces an installed dnd5e (a rerun after a switch used
  to put 6.0.5 back under migrated worlds).
- **The test kit runs during a trial:** `kit-session.sh MODE=up` accepts `strahd-kit` as the launched world
  while a dnd5e trial is open and puts Foundry back on it with `MODE=down`; with any other original world
  `MODE=down` is refused during a trial. Stage 14 refuses every mode but `status` while a kit session is up.
  A failed trial or switch now stops Foundry and the Assistant GM browser before it moves any world folder,
  and stage 3's `FOUNDRY_EXPECT_VERSION` also checks the installed program when no zip is given.
- **The Assistant GM driver declares its features:** `assistant-gm.mjs` has a
  `// assistant-gm features: extra-gm` line, and stage 11 checks that line instead of looking for an
  environment variable's name anywhere in the file (a comment no longer counts). A driver installed before
  this change is refused when an extra GM is involved: run stage 5 again first.

### Player page

- **"New" handouts through a session:** while a session is open, a handout counts as new from the previous session's end, so what the GM revealed during prep still shows New when the table sits down. The session marker is read once a minute instead of every 5 seconds.
- **Time of day only on sunlit scenes:** the "Daylight / Dusk / Night" label shows only on scenes with global illumination on, so a crypt kept dark by design no longer says "Deep night". Weather is unchanged.
- **Roll button fixes:** pressing Roll on the page no longer rolls twice when the card could not be marked afterwards (the button is held back until the GM client restarts), and a Foundry click on a card already rolled from the page does nothing. Requests made before the DC was stored now use the DC printed on the card. With writes switched off the page says rolling is switched off instead of quoting a module setting.

### Module (PR #445 follow-up lows)

- **User writes are narrower:** a guarded write that creates a User is refused when its `permissions` hold a true override, and a guarded `update` of a User is refused when it touches `role`, `permissions`, `password` or `passwordSalt`. The Table user's undo and redo still work.
- **The TV's Table user is not a player in the play log:** its join and leave records carry `tableViewer`, take no scene snapshot, and the Obsidian "Seen in" index and `get-play-stats` skip them, so a TV left on during prep no longer marks scenes and NPCs as seen.
- **TV start script:** the join address match is case-sensitive like the check in the page, and `https://host//join` gives no prefix.

### NPC turn assistant (I-125; PR #460 lows)

- **Honest creature-square note:** the `plan-npc-turn` note says a creature's square costs one
  square more only when it does; with dnd5e movement automation off, or an NPC that ignores
  difficult terrain, it says the square costs nothing extra.
- **Recap-missing hint:** the Recap-missing error on a redone notes put now says how to recover
  (undo the put and put the notes again).

### Tools

- **request-player-rolls takes a DC:** an optional `dc` the card shows and the roll is judged against, as request-ability-check already did for checks.

### Tooling (D-127; review-runner)

- **Review runner on the API credit:** `node scripts/review-runner/run.mjs <PR>...` reviews pull
  requests with the Claude Agent SDK on a separate API key (`REVIEW_RUNNER_API_KEY`), writes the
  review note in the merge gate's format to the vault, commits it, logs each review's cost and stops
  at $95 in total. `--dry-run` shows the plan and spends nothing. The `lane` skill carries the
  hybrid review rules: one round plus one delta check, a third round needs the planner, low-risk
  PRs are reviewed in batches.

### Process (I-143)

- **Reviewer subagents:** three read-only Opus review agents in `.claude/agents/` (`review-guarded-writes`, `review-wire-contracts`, `review-pi-ci`), each with a narrow checklist from CLAUDE.md, D-101 and past review notes, and the review note format the merge gate reads.

### Orange Pi

- **Initiative ribbon portraits on the Pi and in Plan B:** stage 7 takes `DASHBOARD_FOUNDRY_URL`
  (for example `https://play.<domain>`), validates it, keeps it on later runs and writes it to the
  dashboard's settings; Plan B passes its local Foundry address. Without it the ribbon shows
  initials. The remote-access guide explains why no image proxy is needed behind Cloudflare Access.

### Rules check (I-126; second PR)

- **Spent actions:** with the `rules-check` switch on, `check-action` (and the pre-check in front of use-item and attack requests) now warns when the creature has already used its action, bonus action or reaction this turn. The module keeps a short ledger of the activities used through Foundry and counts them from the start of the creature's own turn, so a reaction stays spent until its next turn. A second weapon attack is treated as Extra Attack, not a second action.
- **Stated limit:** only what was used through Foundry is seen. Dash, Dodge, Help, hand-rolled attacks and extra actions (Action Surge, haste) are not, and the report says so.
- **2014 and 2024:** the report adds a rules-version line and warns when an item follows different rules from the creature using it.
- **Fixes:** two same-named combatants are now reported as "cannot tell whose turn" instead of picking the first; the `check-action` description mentions concentration and spent actions again.
- **Module:** new read-only bridge query `getSpentActions`.

### Rules check

- **Advice before you act:** with "AI Tool: Rules check" on, `use-item`, `request-attack-roll` (when the player name is a character and the weapon is one of its items) and a token move in `plan-token-change` now add the rules check to their reply (turn, cost, range, slots, uses). It only advises: nothing is refused or delayed, and with the switch off or on any error the reply is unchanged.
- **Movement check:** a planned move in a fight is compared with the creature's walking speed (or best other speed): within speed passes, up to twice the speed needs the Dash action, beyond that is flagged. Distance is a straight line, so route, difficult terrain and movement already used this turn are not counted.
- **Concentration:** `check-action` warns when a concentration spell would end the concentration the caster already holds, and says which spell.

### Rules search (I-152)

- **The DMG 2024 is searched by default:** it lives in the `aitool-content` "Books" pack, which
  `search-rules` now reads with the other rules packs. `includeWorld` is only for the imported
  adventure text, and the empty-result note says so.
- **Faster after the cache expires:** a stale index answers at once and one rebuild runs in the
  background, so a search no longer waits for a whole pack (the dashboard gave up after 15 s).
- **Fewer wrong matches:** "cone" no longer finds "Con", "uses" no longer finds "us", and "ally"
  finds "allies". Encoded `&lt;` and `&gt;` in rules text read as ‹ and › instead of a space.
- **Settings hint** names the real default packs.

### Tools (I-152)

- **`search-rules` (core, read-only):** full-text search of rulebook journal pages and item, spell and feature descriptions, limited to an allowlist of packages (setting "Rules search packs"; default the Player's Handbook module, `aitool-content` and the dnd5e SRD). World journals and other packs are searched only when asked. Returns the page or item id with a short snippet; the full text comes from `get-compendium-item` or `list-journals`. The `rules-question` prompt now starts with it.

### Voice (Backlog: danish-transcription-tuning, pipeline-vocab-productnames)

- **Transcription default is now large-v3:** on six slices of the David GM test recording (Danish with
  English game words) it spells Danish better than large-v3-turbo (judged by agreement and by reading, there is no reference text) and runs at 0.06 of real
  time, so a 3 hour session takes about 11 minutes. Language stays `da`; the results table is in
  `tools/voice-stack/README.md`.
- **Hotwords are off by default:** `voice-stack.ps1 transcribe` passes `names.txt` to Whisper only with
  `-Hotwords` (a short list did not clearly win). `names.txt` still feeds the pipeline's name fixes.
- **Names the recogniser gets wrong are fixed after transcription:** the session pipeline ships rules
  for KGM to co-GM, Strut to Strahd, Danny to Danni and Poundry to Foundry (`--no-product-rules` turns
  them off, a session `rules.json` wins). Host names such as `kgm.example.com` are left alone.

### Tarokka

- **Clear a reading:** `plan-tarokka-import` takes `clear: true` to remove the current reading. It is
  archived, not deleted, and Undo restores it, so a reading can be reset before a session.

### Tarokka (tarokka-gm-choice)

- **A reading the GM chooses:** `plan-tarokka-import` takes the five cards the GM picked (arguments
  `tome`, `holySymbol`, `sunsword`, `ally`, `strahdLocation`) and stores them as the current
  reading with no draw and without the tarokka-reading module. The Tarokka drawer has a **Choose the
  cards…** form for it (open while **Show cards** is ticked). Cards are checked against their deck
  and cannot repeat; the previous reading is archived and the change can be undone. Reveals already
  go one position at a time.

### Tarokka (I-101)

- **Link suggestions find NPCs in page headings:** `suggest-tarokka-links` also matches headings inside journal pages and returns the page with `heading` and `anchor`, so an NPC that only exists as a heading can be found.

### Tarokka (tarokka-table; D-130 step 2)

- **A Tarokka card table in Foundry:** the AI Tool group in the scene controls has a **Tarokka
  table** button (GM only). Place the five cards face down one at a time, flip them one at a time,
  and **Show to players** opens the table on every player's screen: they see the backs of placed
  cards and the faces of flipped ones, never the position names, the notes or a card that is not
  flipped. Cards are drawn in CSS; a card can get a picture from the world's files. A flip is a
  normal Tarokka reveal, so the dashboard drawer and the player page follow it. This replaces the
  community module `tarokka-reading`.
- **No more `tarokka-reading` import:** `plan-tarokka-import` no longer takes `source:
"tarokka-reading"` or `userId`, the dashboard drawer lost its **Import from tarokka-reading**
  button, and the "Offer this reading to the AI Tool?" dialog is gone. Roll a reading or choose the
  five cards. Readings stored earlier from the module still open. Update the backend and the
  module together: the module no longer answers the old `getTarokkaReading` query, so an older
  backend rolling with `plan-tarokka-import {}` would fail against it.

### Test servers

- **Safer test server setup (PR #435 review lows):** `config.ps1` refuses a server Root that is, or
  sits inside, another server's Root (they would share data and one lock). The start-of-session
  alerts hook now reads server C's lock like B's ("Test server C lock"). The forbidden-port lists
  of the voice stack, the LiveKit proof of concept and the Pi rebuild drill include test servers B
  and C, a test checks that Plan B and those lists cover every port in `servers.json`, and the
  `local.json` example names `local.B.json` / `local.C.json` with a free port.

### Dashboard (I-127)

- **Version tracker on by default:** the module version tracker shows in the dashboard header without
  switching it on first. A stored prefs file without the setting reads as on; turning it off still
  sticks.

### Demo video

- **Slower pace (video-voice):** `demo:compose` keeps the screen still for `HOLD_AFTER` (2 s) after a click, so a viewer can see its result before the next step starts. With narration at about 150 spoken words a minute the GM videos run about 2:45 and 4:00 (Danish) and 2:50 and 4:15 (English).

## v0.22.0 (released 2026-10-20): undo for everything, scene mood and restore, the NPC turn assistant, remote access, the pruned Pi build that follows release tags, Obsidian and test kit work

**Unchanged:** the module id, the socket channel, the `foundry-mcp-bridge.*` method prefix, the settings
namespace and the WebSocket port 31415. **Removed:** the WebRTC path (port 31416, test 31516, and the
`FOUNDRY_CONNECTION_TYPE`, `FOUNDRY_STUN_SERVERS` and `FOUNDRY_WEBRTC_PORT` settings; the module's
"Connection Type" setting). **Added:** new bridge queries (`planSceneMood`, `getSceneMoods` and others listed
below), `module-request` and `module-reply` messages and a capabilities list in the bridge's handshake, new
tools (the bridge serves 93) and new feature switches: scene mood and the NPC turn assistant ship off, the
table viewer and undo for everything ship on. Update the module and the bridge together. The Orange Pi builds
the newest release tag, not `main` (D-126).

### Docs (campaign plan, D-126)

- **Campaign plan moved out of the public repo:** the Curse of Strahd plan now lives in the private vault, and links to it in the docs and code comments point to a note saying so. Test fixtures use neutral names. Older commits still hold the file.

### Development (tool call log)

- **Tool call log (D-126, I-113):** every MCP tool call writes one line (time, tool, tool set, ms, result size, ok or error, no arguments) to `<data folder>/_usage/<date>.calls.jsonl`. `npm run usage:calls` counts calls per tool and set, errors, slowest calls and the tools never called, so the tool sets can be trimmed on data. `FOUNDRY_AI_USAGE_LOG=off` turns it off.

### Dashboard

- **"Co-GM" is retired as a visible name:** the AI panel is "AI commentary" (its button, settings
  label, close button and ask box say AI), its whispers to the GM start with "🧠 AI:", and the
  page titles, messages, setting hints, vault note texts and docs say "the dashboard". Internal
  names stay (`cogm-dashboard`, `cogm_*` keys, `COGM_*` variables). The dashboard's own name is
  still open.
- **"co-GM" follow-ups (#136):** the README banner's tagline and alt text say "a real-time
  dashboard for the GM" instead of "co-GM dashboard" (the tagline redrawn in the brand's
  JetBrains Mono, the rest of the image unchanged, and the em dash gone). The AI commentary's
  persona no longer calls itself "Co-GM": it is the AI behind the dashboard's "AI commentary"
  panel, so its replies match the panel name and the "🧠 AI:" whispers.
- **React page loads faster:** Tools, Tarokka, Prep, Party, Handouts, Player links and Module
  diagnostics load from their own chunks, so the first load is 140.2 KB gzip instead of 150.5 KB.
  The three that sit in a view download right after the page draws, the others when the browser is
  idle; a failed download shows a toast instead of a blank page. The bundle budget lists each chunk.
- **Layout trial and the session:** if the session opens or closes while the old page's layout trial
  is running, Stop or Escape no longer puts back the tab the GM had pinned before the trial.
- **A GM behind Cloudflare Access stays on the GM page when the sign-in cannot be checked:** when the
  dashboard cannot verify the Access token it was sent (the keys did not load, they rotated, or
  GM_EMAILS is set without the CF_ACCESS settings), `/api/state` marks the answer and both GM pages
  stay put instead of sending the browser to the player view. A reload heals a rotated key; a missing setting still needs the fix, and the page says so (#346 follow-up).
- **The GM pages say why they are empty on a stale GM link:** one line under the header, "This
  browser's GM link is not accepted any more. Open the GM link again." (the old and the new page).
- **Help links to the wiki (D-108):** the help side panel has an "Open this page on the wiki"
  link that opens the same guide page, at the same heading, on the wiki. The module settings Help
  button already opened the GM guides there. The GM guide's Help section says so.
- **Lighter danger text:** one new colour, `--bad-text` (the danger red mixed toward the text colour, as the Enemy tag already did), is used for red text on its own tint on both dashboards: the Damage and Death chip, the module error badge, death saves, Destructive tags, the Not ready line and the Pre-flight button. They now pass the contrast check, and their entries are gone from the known-violation lists.
- **Keyboard and screen reader fixes (React dashboard):** the change list in the confirm window and the Module Diagnostics list can be scrolled with the keyboard, and an empty picker no longer announces an empty listbox.
- **Old dashboard:** Stop (or Escape) on the layout trial now gives the page back and returns to where the trial started, instead of pinning it to During. Use and picking a layout still keep you on During.
- **Short GM tokens refused off loopback:** when `DASHBOARD_HOST` is not a loopback address, the
  dashboard refuses to start unless `GM_DASHBOARD_TOKEN` is at least 32 characters (the error
  gives the length, never the token). Loopback setups and the Pi's token (24 random bytes, 32
  characters) are unchanged. A Docker or other off-loopback setup with a shorter token must replace
  it before upgrading (`openssl rand -hex 32` gives 64 characters).
- **Header focus:** after a theme pick or a GM Actions click in the new dashboard, the keyboard
  focus stays on the control once the save settles (it used to fall back to the page start).
- **Links inside a guide work in the new dashboard's help panel:** a link to another guide page
  (for example "Getting started" in the guide index) opens that page in the same panel, and the
  "Open this page on the wiki" link follows to the new page. Before, those links did nothing.
- **The guide says where the wiki link is:** "Open this page on the wiki" is in the help panel of
  the new dashboard only for now, and the dashboard guide now says so.
- **Help panel on a phone:** the "Open this page on the wiki" link has its own line under the title,
  so a long guide title no longer wraps into five lines. A link to a heading scrolls to it every
  time you press it, not only the first time.
- **Recent Changes, Everyone tab (I-109):** Recent Changes has an **AI** tab (the list as before)
  and an **Everyone** tab with the last 7 days of changes by players, the GM and the AI, with a
  person filter, the lines of each change, an "Undone by ..." badge, **Undo** and **Redo**. Undo
  shows what it will put back and asks first. When a later change touched the same thing it asks
  **Just this** or **Everything since**; **Advanced** has **Rewind the whole table to here**, which
  shows the count and asks twice. The tab is hidden when the bridge is too old to have
  `list-changes`.
- **`/api/state` carries the GM's screen choices:** the GM role's state now has `prefs` (null
  until the world is known), the same as the stream's `prefs` event.
- **Panels that load late (React dashboard):** after a panel failed to load, clicking its button
  again now opens the drawer with the error and a hint to reload, instead of a dimmed page with
  nothing on it. Escape closes the drawer that shows while a panel is still loading. A docked
  panel that has the focus keeps it when the real panel replaces it. (Backlog: lazy-panel-lows-2;
  #356 review L1, L2)
- **Panels that load late:** a drawer opened before its download finished (Tarokka, Tool runner,
  Prep, Party, Handouts) shows an empty loading drawer instead of a dimmed page with nothing under
  it, and a docked panel's slot no longer jumps when it arrives. If the download fails, the drawer
  and its backdrop close along with the toast.
- **New dashboard, Live Feed:** once the feed holds 120 events, the head says how many are on
  screen, for example "120 of 340 events". An event from another day shows a short date before its
  time ("Oct 9, 8:00:00 PM").
- **New dashboard, lost connection:** when the page loses its live link to the dashboard server for
  more than a few seconds, the header says "Connection lost, reconnecting…" once for every panel,
  and it goes away when the link is back. If the browser gives up on the link, the header says to
  reload the page.
- **The session-notes card shows how the last notes pass ended:** "Last notes pass: ..." (done,
  paused, incomplete, failed, waiting or published), read from the newest session folder's
  `notes/status.json` in `FVTT_SESSIONS_DIR`. It shows even when no notes are staged yet, so a
  failed or paused pass is visible. GM only.
- **The GM token leaves the address bar:** after the GM page saves `?token=` in the browser it
  removes it from the address with `history.replaceState` (other parameters and the hash stay),
  so the token does not stay in the browser history.
- **Recent Changes on the new dashboard:** the list of changes with Undo is now on the new
  dashboard (`/next/`), in the During and After views. The AI tab shows the AI's guarded changes
  and the Everyone tab (when the bridge has `list-changes`) shows everyone's, with a person filter
  and Redo. Undo works as on the full dashboard: the AI tab asks in the confirm window, the
  Everyone tab plans the undo and asks (just this, everything since, or the advanced rewind), and
  a reveal is undone with the plain undo after its own confirm. The list reloads when a change
  lands, also one made in Foundry (the `gm-change` event). It is a fold card in During and loads
  as its own chunk.
- **GM Actions switch in the new dashboard's header:** the "⚔ GM Actions: on / off" button of the old
  page. A click flips the master switch on the server and every open dashboard follows; if the
  server does not answer, a toast says why and the switch stays as it was. (Backlog: ports-header;
  React dashboard port)
- **Play session marker in the new dashboard's header:** the status ("No session", "Session since
  19:30"), a Start / End session button and, with the Obsidian mirror on, a link to the campaign
  Home note, as on the old page. It writes only to the session log, never to the game. (Backlog:
  ports-header; React dashboard port)
- **Theme picker in the new dashboard's header:** the old page's Theme select (Neutral or The Veil)
  for the look of this world, which the players' page follows. A pick is saved on the server and
  the page changes look when the server answers; a theme another dashboard page chose now arrives
  on the live stream and moves the picker too. If the save fails, a toast says why and the picker
  goes back. The Mist choice stays on the old page for now. (Backlog: ports-header; React
  dashboard port)
- **After in the new dashboard:** the After view at `/next/` now has what the full dashboard's After has: Tonight's stats (rolls, most damage, highest roll, who went down, the session line, Copy the stats for Discord, Open the session note in Obsidian, Refresh) and the Session notes card (Read in a side pane, Put in Foundry, Approve without revealing, Undo, About the switch). Nothing loads until After is on screen. This is part 2 of making the new dashboard the default (D-126).
- **The combat strip in the new dashboard:** the turn order is in the During view's strip slot, as
  in the full dashboard. It has one row per combatant in the order Foundry sends them, with the
  initiative, name, PC, Enemy or NPC tag, conditions, death saves and hit points with a bar. It
  shows while a fight runs (and in Full), and the layouts place it as before. The layout trial's
  Auto step shows its sample fight there too.
- **Damage, Heal and Condition from the strip:** with Combat buttons and GM Actions on, click
  combatants to pick them and use Damage / Heal or Condition. Each opens the Tool runner on
  `plan-actor-change` with the picked names filled in. Nothing is changed from the strip itself:
  you press Run there and confirm as for any guarded change. The full dashboard applies a
  one-click change straight away; the new one asks first.
- **Boss prompts fixed:** the reaction button (R) now shows only on a boss that is still standing
  (one with legendary actions or a lair), and only while Boss prompts is on. The Boss prompts
  switch shows whenever it is on or a boss is in the fight, so it can always be turned off. In the
  full dashboard a switch left on gave every combatant an R button in later fights, with no way
  to turn it off.
- **A fight is marked old when the bridge is away:** the strip keeps the rows and says "The bridge
  is away: this is the fight as last seen." The rows are dimmed and the action bar and R buttons
  are switched off until the bridge is back.
- **Conditions show in every layout:** the full dashboard hides the condition chips in the strip
  except in Auto during a fight. The new dashboard shows them in Cards and Simple/Full too.
- **Keyboard and screen readers:** rows can be picked with Tab and Enter or Space, and say whether
  they are picked. Each R button has a name ("Reaction ready: Name" or "Reaction used: Name") and
  a state, and ticking it no longer moves the keyboard focus. The hit point bar and death saves
  are also written out in words. A fight with nobody in it says so.
- **React dashboard: focus after the confirm window:** the confirm window now remembers the button
  that started the change before the panel disables it, so on close focus goes to that button, or
  to its drawer while the change still runs and back to the button once it is enabled again. This
  covers Party as well as Handouts; before, Party left focus on the page body. Reveal next in
  Handouts stays disabled until the queue has reloaded, so it never offers the page just revealed.
- **The React dashboard gets Module diagnostics and Help (D-109):** the new page at `/next/`
  shows the Foundry module errors and warnings from the live stream (with the overdue space-check
  note) and opens the GM guides in a Help pane, with a "?" on each panel heading. One live stream
  connection feeds every panel. Playwright covers both panels, and a server test checks that the
  player-links routes answer 401 when a player token is set and the caller has none.
- **React dashboard: #271 and #272 review follow-ups:** a drawer that is already open comes to the
  top again when it is asked for (the GM Actions gate's Pre-flight, the Tool runner's own gate),
  and Escape now always closes the drawer on top, not the one opened last. After Hide cards the
  Pre-flight row keeps the keyboard focus. A Tool runner Undo that GM Actions refuse focuses the
  Enable GM Actions button whether the drawer was open, under another drawer or closed. When the
  server refuses a change because GM Actions are off, the page shows them off at once instead of
  waiting for the stream. The Tool runner's form reads the server's list of tools whose confirm
  flags the confirm window answers, instead of a copy.
- **React dashboard: the Advanced menu:** the header's panel and tool buttons moved into an
  Advanced ▾ menu, as on the old page (GM guides; Prep, Party, Handouts, Tarokka; Tools, Module
  diagnostics, Player links). Arrow keys move through it, and a drawer picked from it keeps the
  focus. A drawer that is already open comes to the top instead of closing. Pre-flight stays in the
  header, where its status shows.
- **React dashboard: #276 review follow-ups:** a drawer that is already open and picked again from
  the Advanced menu takes the keyboard focus as it comes to the top, instead of leaving it on the
  page. The Tool runner's Enable GM Actions button takes the focus whenever it appears after a
  refusal, not only when it was already drawn.
- **The React dashboard gets the Party drawer (D-109):** a 🛡 Party button on `/next/` shows the
  dnd5e party as the old page does (members with HP, AC, passive Perception, hit dice,
  conditions, death saves and tokens; the group picker; travel pace, combat and rest), and runs
  its four one-click changes (pace, into the encounter, place the party, rest requests) through
  plan and apply, with Undo on the toast. With GM Actions off nothing is planned and Pre-flight
  opens. Playwright covers every section, the empty and failed states, each change, Undo and the
  refusals.
- **The React dashboard gets the Pre-flight drawer (D-109):** the first drawer on `/next/`, with
  the tool's checks, the verdict on the header button, the spoiler-scan findings, the version
  banner and the hand checklist (its ticks are shared with the old page). It runs again by itself
  when Foundry comes back. Ready for session and the Tarokka "Show cards" check follow in later
  PRs. Playwright covers the drawer, including the real route with the bridge down.
- **The React dashboard gets the Prep drawer (D-109):** a 📋 Prep button on `/next/` opens the
  same facts as the old page: last session (scenes, fights, downs, handouts, beats with All beats),
  open quests and campaign parts with Open buttons, the Next session journal, the handout queue,
  bosses, the pre-flight count with a jump to Pre-flight, recent changes and the Tarokka note.
  It only reads. Playwright covers every section, the empty and failed states and the Open calls.
- **The React dashboard gets Ready for session (D-109):** inside the Pre-flight drawer on
  `/next/`, as on the old page: the switch chips with GM Actions, Ready for session, Turn them off
  again with the same toasts (including a switch Foundry did not change), and Start the session
  log. GM Actions follow the live stream, and the pre-flight row runs again after each change.
  Playwright covers the block, including the real route with the bridge down.
- **The React dashboard starts (D-109):** a new dashboard page in React + TypeScript + Vite at
  `/next/`, next to the old page, with Radix UI primitives, TanStack Query and Playwright browser
  tests in CI. It keeps the old look (it links the same stylesheets and themes). The first panel
  on it is Player links; the old page is unchanged and stays the default. The build puts it in
  `dist/web`, so the Docker image and the Pi get it with the rest.
- **The React dashboard is now the page at `/` (D-126):** the old page stays at `/legacy/` until after G1 (an **Old dashboard** button in the header and a link in the banner), `/next/` redirects to `/` and keeps the query, and `/player`, `/me` and `/open` are unchanged. The Obsidian plugin's plan link (`/?plan=<planId>`) now works on the React page too: it opens the plan's confirm window once GM Actions are on. The "preview" wording is gone from the header and the banner. The test kit and the demo takes open the old page at `/legacy/`.
- **The layout buttons that wait for the world can be reached with the keyboard:** before Foundry has
  told the new dashboard which world it is, the Cards, Simple/Full and Auto buttons and "Use this
  one" look off and do nothing, but the keyboard still lands on them and a screen reader reads why
  they are off.
- **Escape keeps your place:** when Escape ends the layout trial from inside its guide, the focus
  moves to the layout switch instead of the top of the page.
- **The During folds in the new dashboard:** the four During cards (Live Feed, Recent Changes,
  Handouts and Party) have a fold button first in their head, as in the full dashboard. A folded
  card shows only its head, and a click on its title opens it. Each layout starts with the same
  cards folded as before (Cards folds Handouts and Party, Simple/Full folds nothing, Auto in a
  fight folds the feed and opens Party, and a phone folds the feed). On a screen 900 px wide or
  more, opening a side card folds the other side cards. The Live Feed and Recent Changes are still
  placeholders there, with the same head and button.
- **Your fold choices are kept:** in the full dashboard the folds started over every time a fight
  began or ended and every time the window crossed 600 or 900 px. In the new dashboard a card you
  folded or opened stays that way for the same layout, fight and width, until you reload the page.
  Auto still shows its combat look the first time a fight starts, and going back to calm gives you
  the calm cards as you left them. Leaving During and coming back keeps the folds too, and a
  folded card keeps what it loaded.
- **The fold button has a name:** screen readers hear "Fold Party" or "Open Party", with the state
  and the card body it controls. The title click stays a pointer shortcut; the button is the
  keyboard way. The four fold clicks (`dash.during.fold-feed`, `-changes`, `-handouts`, `-party`)
  are now in the usage catalogue, so the usage report can say when they were never used.
- **Fix:** a stale comment in the stylesheet said a folded card keeps its count; no card shows one.
- **Screen choices saved at the same time no longer undo each other (new dashboard):** when two
  saves overlapped (a layout click while the quiet hint count was still being saved, for one) and
  the first failed, the page put back the old values of the whole object and lost the second
  choice from the screen. A failed save now takes back only its own fields, and an older answer
  that arrives after a newer change is ignored.
- **The layout trial is easier to follow with a screen reader (new dashboard):** the step is
  announced from a live region that is always in the page, so the first step is no longer missed.
  After "Use this one" or "Stop" the focus moves to the layout button instead of dropping to the
  page. The layout buttons, "Use this one" and Combat buttons now say why they are off (Foundry has
  not told the dashboard which world it is yet) in a way a screen reader reads, not only in a
  tooltip.
- **Escape closes a tooltip or popup first (new dashboard):** with the layout trial running, an
  open tooltip or popup takes the Escape key and the trial goes on; the next Escape ends it.
- **The During layouts in the new dashboard:** the During screen now has its bar with the Cards,
  Simple/Full and Auto switch, the "Show everything" button, the note for Auto and the quiet hint,
  and the Advanced menu has its "During screen" group (Combat buttons, Try the During layouts). The
  choice is the same one the full dashboard keeps for the world, so a layout picked on either page
  shows on the other, and the Before card with the layout trial (Try the layouts, Keep Cards, and
  the guide with Use this one, Next and Stop) works as it does there. The turn-order strip, the
  folds, the Live Feed and Recent Changes are not in the new dashboard yet and keep their
  placeholders.
- **The layout trial shows the button its text points to:** in the full dashboard the Simple/Full
  step says "Show everything on the bar switches to Full", but the trial hid that button. In the new
  dashboard the button shows during the trial and previews Full without saving it; "Use this one"
  keeps the layout and the view you were looking at.
- **No error before the world is known:** until Foundry has told the dashboard which world it is,
  the layout buttons and the Combat buttons entry are off, with a note why, instead of failing with
  a "Could not save the screen choice" toast.
- **React dashboard: the Tool runner's gate focus expires (#280 review):** a change refused for GM
  Actions asks for the focus on the gate bar's Enable button, and the request now lasts about a
  second. Before, a refusal that never drew the bar (a 403 for another reason, or the stream saying
  GM Actions are on first) left the request waiting, so GM Actions going off later took the focus
  from the field being typed in, and the next opening of the Tool runner went to the gate button
  instead of its usual first button.
- **React dashboard: guarded changes after the #243 review:** an apply or undo whose answer got
  lost on the way back (the bridge link dropped, a proxy gave up, or the network failed) now says
  it may have applied and points to Recent Changes, as a timeout already did. Opening Pre-flight
  before the live stream has sent its settings no longer leaves the GM Actions gate shut while
  Pre-flight shows GM Actions on. A tool answer that says it failed is logged with its kind, not
  as a network error.
- **React dashboard: guarded changes after the #239 review:** Escape with a toast showing closes
  the drawer or panel under it and keeps the toast, so a GM closing a drawer right after a change
  keeps the Undo button. GM Actions count as off until the live stream says otherwise (no plan
  left behind by an early click). An apply or undo that times out at the bridge says it may have
  applied and points to Recent Changes, and the panels reload in case it did. Usage logs record
  the server's failure kind (tool, timeout, channel) as the old page does.
- **React dashboard: Handouts after the #248 review:** Reveal next reloads the queue after every
  attempt, so a cancelled or failed reveal no longer shows old rows until Refresh. When the confirm
  window closes, focus goes to the drawer while the reveal runs and back to Reveal next once there
  is a next page, instead of landing on the page body.
- **The React dashboard gets the Handouts drawer and the confirm window (D-109):** a 📜 Handouts
  button on `/next/` shows the reveal queue (the next page marked, its scene and who it is for)
  and each revealed handout with a tick for every player who has opened it, as the old page does.
  **Reveal next** opens the confirm window with the plan's summary and what it changes; a reveal
  is destructive, so **Run destructive action** waits for the "I understand" tick, and the toast
  has Undo. **Show it now** goes with one reveal and unticks after it. **Remove** takes a page off
  the queue without GM Actions. The drawer reloads after any apply or Undo (the old page left it
  stale until Refresh) and when a player opens a handout. Any one-click change whose plan is not
  an ordinary write now asks in the same window instead of sending the GM to the full dashboard.
  Queueing a page still happens on the full dashboard (**+ Queue a page** links there).
- **The Live Feed in the new dashboard:** the session events are in the During view's feed slot,
  newest first, as in the full dashboard. Each event shows its line (a roll shows its full
  breakdown), its kind and the time, and the head counts every event since the page loaded. The
  newest 120 stay on screen. The card still folds with its button, and it has the "?" to the
  guide like the full dashboard's. Like the full dashboard's feed it has no filter, clear or pause.
- **Faces and the bridge:** before the first answer the card says it is loading, a quiet table says
  "Waiting for events…", and while the bridge is away it keeps the events and says "The bridge is
  away: new events will show here when it is back." With no events yet it says the bridge is away
  instead of waiting.
- **Live Feed fixes:** events are ordered by the time they happened, so a replay after a reconnect
  can no longer put old events on top of new ones. The count says "1 event" instead of "1
  events". An odd event kind from a module can no longer break the page.
- **Keyboard and screen readers:** the events are a named list that you can scroll with the
  keyboard (Tab to it, then the arrow, Page and End keys). New events are announced as one short
  message per batch, so a burst of hits is not read out one by one, and the events already there
  when the page loads are not read out at all.
- **Combat strip fixes (new dashboard):** a page that was disconnected while the fight ended no
  longer keeps showing it as live (the dashboard now answers every new stream with the fight or
  "no fight"). Damage / Heal and Condition send the token, so two "Wolf" rows are two targets, and
  the Tool runner names them under the field. One failed poll no longer greys the strip: the
  panels wait five seconds on "not sure" before they say the bridge is away (a dropped link shows at
  once, and stays until the bridge is back). The Live Feed's screen reader line is spoken again
  when two events read the same. The Enemy tag has a lighter red that can be read, and the "bridge
  away" look keeps the text's contrast.
- **React dashboard: Pre-flight checks Tarokka's Show cards:** Pre-flight lists "Tarokka cards
  hidden" again, as on the old page. When the GM Actions gate opens Pre-flight over a Tarokka
  drawer with Show cards ticked, the row warns, and its **Hide cards** button unticks it from
  Pre-flight. The row shows even when the tool's own checks did not run, and
  a ticked box counts as one more "to look at" in the summary.
- **React dashboard: the drawer opened last is on top:** when the GM Actions gate opened Pre-flight
  from Tarokka, Handouts or Party, Pre-flight opened under the drawer that asked for it, out of
  sight, while Escape closed it first. The drawer opened last now covers the others, the same one
  Escape closes.
- **The React dashboard gets the Tarokka drawer (D-109):** a 🃏 Tarokka button on `/next/` shows
  the five positions of the current reading, their links and whether each is revealed, as the old
  page does. **Import from tarokka-reading**, **New reading** and a **Link** pick apply in one
  click with an Undo toast; **Reveal** opens the confirm window and waits for the "I understand"
  tick. With **Show cards** off the card names and notes are no longer on the page at all, only a
  blurred placeholder, and the box unticks when the drawer closes. An open link search or reveal
  draft now survives a reload, a failed reload keeps the reading under the error, and a link
  search shorter than two characters says so without asking the bridge. With GM Actions off
  nothing is planned. The 📓 Obsidian link shows once the vault and the world are known. One
  change runs at a time in the drawer: while a reveal waits on its plan or its confirm window,
  Import, New reading and the other Link and Reveal buttons wait too, so a reveal can no longer
  land on a card a new reading just dealt. A reveal that went in closes its form and clears the
  text, so a second click cannot plan it again as an update of the players' page.
- **React dashboard: Tool runner review follow-ups (#267):** `apply-planned-change` and
  `undo-change` no longer show their `confirm` and `confirmDestructive` ticks (the confirm window
  answers them), so the form has no required `confirm` box and the Undo window no longer lists
  "confirm: false". The confirm window shows a picked value after its name ("Vallaki (s2)"), so two
  scenes or tokens of the same name stay apart. Number fields name text that is not a number
  instead of dropping it, and a picker's Show all and filter no longer carry over to another tool.
  An Undo from a Tool runner toast that GM Actions refuse says the Tool runner's text and opens the
  Tool runner at its GM Actions bar, even after the drawer closed.
- **The React dashboard gets the Tool runner (D-109):** a 🛠 Tools button on `/next/` lists every
  bridge tool by category with a search, and opens one as a form built from its parameters, with
  **Pick…** lists for anything that names a scene, a token, a page, a plan and so on. Reads run at
  once and show their result under the form. A plan typed by hand always opens the confirm window
  before it applies (Enter in a field never applies a change by itself), and so does any other
  write; the toast has Undo. With GM Actions off nothing is planned, and the gate bar's **Enable
  GM Actions** turns them on. **+ Queue a page** in the Handouts drawer now opens it on
  `plan-page-reveal` with the queue action and the active scene filled in. Better than the old
  drawer: a prefilled or picked value shows its name under the field (a scene id shows the
  scene's name), the confirm window names what an id points at, each tool keeps its form while
  the drawer is closed or another tool is open, numbers and JSON are checked before anything is
  sent (all problems at once), plans are tagged `plan` in the list, and a click on Run while a
  Pick… list is open is no longer lost.
- The new dashboard's Before / During / After tabs stay correct when the bridge is down: After now turns into Before after 12 hours even if every check of the session fails, and a hidden browser tab keeps checking once a minute so the moment is current when you come back.
- In the neutral theme the selected moment tab has its ring and glow again.
- The old dashboard page now reads when the session ended from the bridge, as the new page does, instead of a value kept in the browser, so the two pages agree on After.
- Tests: the new dashboard's view and Tool runner tests wait for the right moment before they count calls or reopen a drawer, so they no longer depend on timing.
- **The React dashboard gets the Before / During / After views (D-109):** the header on `/next/`
  has the three moment tabs, and each view holds its panels in the page: Pre-flight (with Ready
  for session) and Prep in Before, Party and Handouts in During, Prep and Handouts in After. A
  panel in the page has no close button, no dark backdrop and Escape leaves it alone; its header
  or menu button scrolls to it instead of opening a second copy. The moment follows the play
  session (open is During, ended in the last 12 hours is After, else Before) and a tab click holds
  the pick until a session starts or ends. The page waits for the first session answer, so a
  reload during play no longer shows Before first. A panel that stays in the page when the moment
  changes keeps what it loaded; one that comes back loads again, as when its drawer opens. The
  tabs work from the keyboard (arrow keys, Home, End), and when a moment change takes away the
  panel holding the focus, the focus goes to the new tab. Live Feed, Recent Changes, the feature
  cards and the After stats show a short card that points to the full dashboard until they move.
- **get-play-session says when the last session ended:** a closed session now also gives
  `endedAt` (its end marker, or its last activity when it went quiet), so After shows on any
  browser and after a reload, not only in the browser that saw the session end.
- **The live stream comes back by itself:** after a dashboard restart or a tunnel 502 the browser used to give up on the live stream for good, and the page stayed stale until a reload. The new dashboard, the full dashboard and `/player` now make a new connection after a short wait (2, 4, 8, then 10 seconds). The new dashboard's header says "reload the page" only after three new connections in a row failed, and still keeps trying.
- **Screenshot tests and a bundle budget for the React dashboard (UI-01, UI-05):** Playwright
  screenshots of the Before, During and After views, every ported drawer, the Advanced menu and the
  version banner, in both themes at 1440, 1080 and 390 pixels wide (78 baselines, made in the
  Playwright Linux image so they match CI), plus an axe accessibility check on each screen.
  `npm run test:visual` runs them in Docker and `npm run test:visual:update` refreshes the
  baselines. A new CI job, `dashboard-visual`, runs them and keeps the diff report as an artifact.
  `npm run bundle:budget` fails the build when the dashboard's first-load JavaScript or a lazy chunk
  grows past its recorded gzip limit. Playwright moves from 1.63 to 1.64.
- **Design tokens and a shared Panel for the React dashboard (UI-02):** spacing, type, motion,
  layer and focus-ring tokens in `themes/brand.css` (The Veil sets only its own slower
  `--ease-mist`), and a small component set in `web/src/ui`: `Panel` with six states (ready,
  loading, empty, error, bridge down, gated), `Card`, `Section`, `Stat`, `Pill`, `Button`,
  `IconButton`, `EmptyState`, `ErrorState`, `Skeleton` and `QueryState`, which turns a TanStack
  Query result into the right state so no panel writes its own "Loading…" and "Couldn't load".
  Drawers, panes over the page and every ported panel now use them. Nothing changes on screen (the
  screenshot tests stay at zero diffs) and the old page is untouched. The dashboard README has a
  "Building a panel" section for the next ports.
- **Storybook for the React dashboard (UI-03):** every `ui/` component, every shared component
  (drawer, pane, confirm window, toasts, the moment views, the menu and the picker) and every
  ported panel now has stories in every state it can be in, with made-up data and no bridge: loaded,
  empty, loading, failed, bridge down, GM Actions off, long names, eight characters, the Veil theme
  and a phone width. `npm run storybook` runs it, with the theme and the mist in the toolbar and
  the same stylesheets as the real page; `npm run build-storybook` builds the static site, which
  the wiki workflow publishes under `/storybook/`. It is a dev dependency of the dashboard package
  only, so the app build, the Docker image and the bundle budget do not change. The screenshot
  tests photograph every story too (one extra Playwright project, `stories`, which reads
  Storybook's `index.json`) and run axe on each, in the same `dashboard-visual` CI job. The
  dashboard README has a "Stories" section for the next ports.
- **Radix set for the React dashboard (UI-04):** the dashboard now takes Radix from the single
  `radix-ui` package instead of three `@radix-ui/react-*` ones, and `web/src/ui` gets styled
  `Tooltip`, `Tabs` and `Popover` on the design tokens (they follow The Veil and respect reduced
  motion). The three icon-only buttons (the "?" after a pane's title and the close buttons of
  drawers and panes) now show a tooltip on hover and when you Tab to them; Escape closes the
  tooltip first and leaves the focus where it was. Their names for screen readers and the test kit
  are unchanged. The screenshot tests stay at zero diffs.
- **Screen readers keep hearing "Loading…" (React dashboard):** a panel's body is no longer marked
  busy while it loads, because a busy parent can make a screen reader hold back the "Loading…"
  message inside it.
- **Standing conditions are a status, not an alert:** when the bridge is down or a switch is off,
  the panel now says so politely instead of interrupting. A real error is still an alert.
- Tests now cover the "Close (Esc)" tip on a drawer's close button and the roles inside a list.
- **Screen readers hear a panel change state (React dashboard):** "Loading…" is now a polite
  status message and a failure (an error, the bridge being down, a switch being off) an alert, so
  a screen reader says when a panel starts loading or fails. A panel's body is marked busy while
  it loads, and loading bars keep their "Loading…" text for screen readers. In a list the role sits
  inside the row, so the list keeps its items. Nothing changes on screen.
- **Close buttons no longer say "Close" twice:** the tooltip on the close buttons of drawers and
  panes now reads "Close (Esc)", so a screen reader hears the name and the shortcut instead of the
  same word twice. An icon button now needs a tip that adds to its name.
- **Version tracker follow-ups (I-127):** the online lookups now close the reply body after an error, redirect or oversize answer. A module whose newest release needs a newer Foundry than the installed one shows "(needs Foundry X)" beside "Update available". The private-address guard also refuses `::7f00:1`, `64:ff9b::`, `.lan`, `.home.arpa`, `fritz.box`, `198.18.0.0/15` and multicast.

### Docs

- **`.env.example` explains `DASHBOARD_ALLOWED_HOSTS` for a Tailscale name or a LAN address:** the dashboard refuses any other name with 421 `host-not-allowed`, so the example now shows the full Tailscale name and a LAN address, and says the short name needs its own entry.
- **Fewer "Allow" clicks in Claude Desktop:** the connect guide now has a short step that sets both tool groups of each Foundry connector to Always allow (the plan and confirm is the guard for writes), and says how to go back to Needs approval. The GM guides now name the connector switch as + then Connectors. Claude Desktop keeps this choice in the account, so the installer cannot preset it.
- **GM guides match the React dashboard:** the status lights, world line, Pause/Tone/Model, Features cards, AI commentary and storage banner are marked "old dashboard only"; the checklists and troubleshooting now point at the Pre-flight line and the "Connection lost" mark; the `/legacy/` note says "until after session 1" and lists what is only there.
- **GM guide, find-it-in-Advanced pass:** the dashboard page says which panels sit under Advanced,
  explains the Before / During / After views and the Versions entry, and the other GM pages name
  Foundry's own Combat Tracker where the skull is meant.
- **README, dashboard reference and runtime test plan:** no combat controls the strip lacks, and
  the AI commentary is marked as old-dashboard-only.
- **Foundry GM coach skill (D-097):** `npm run gm-coach` builds `foundry-gm-coach.zip`, a skill
  for the GM's own Claude account (it works on the free plan): the verified Foundry 14 / dnd5e 6
  reference pages (without their automation and test-server parts) and the GM and player guides,
  with instructions to answer from those pages first, say when it uses general knowledge, never
  search the web, and say when unsure. CI tests it and keeps the zip as a download. A new GM page,
  "Your GM coach in Claude", says how to add it, how to ask, and the Claude Project fallback.
- **Prep and expectations:** a new GM page on what to prepare for a session, the expectations talk
  with the players, the ability score talk and a session 0 agenda the GM can change. The GM coach
  skill opens it for prep and planning questions, asks a few questions first, offers options and
  leaves the choices to the GM, and answers in the GM's language (Danish keeps English game terms).
- **Prepare session 0:** on the table's server steps 2 and 3 are now a check, since a Pi stage set
  the player creation settings (D-113). The ability score step says to tick only the agreed method.
- **Make your character:** why a table may prefer the standard array, our table keeps to the 2024
  Player's Handbook, and a line on knowing your own character.
- **Game night runbook (GM, D-097):** one page for the night: the game is Foundry and keeps going
  when Claude, the dashboard or the recording fail (D-077); what to do when Foundry does not load,
  a player cannot connect, it is slow, or the server is down (plan B from last night's backup on
  the admin's PC; its technical steps follow with the plan B rehearsal); when to call for help.
- **Claude Free or Pro (GM):** what works on the free plan (skills, projects, the desktop app),
  where its five-hour limit shows and how to stretch it, what Pro adds, and what is still unclear
  (the local connection on Free, to be tested on the GM's PC), with Anthropic's pages as sources,
  checked 2026-10-08.
- **Prepare session 0:** two small additions from the player-guide run: ask players to reload after you
  change Actor Studio settings, and add a Spellbook to each wizard by hand (the Player's Handbook
  module's wizard starting equipment has none).
- **Pictures in the character guides:** "Make your character" and "Prepare session 0" show each
  step with screenshots from the local test server (no licensed text readable), and their wording
  now matches what Actor Studio and Foundry show: the settings category and pack names, the reload
  after saving sources, the welcome window, and species listed once per lineage.
- **Character guide, species and steps:** "Make your character" tells players what to do when the
  species list shows plain "Elf" three times (Actor Studio builds without the lineage label fix),
  and its step count example matches the picture.
- **Character guide, species picture:** the Species step shows "Elf, High" as the list names it
  (Actor Studio with the lineage label fix, now on the Pi), so the plain "Elf" fallback sentence is
  gone.
- **Join the game walkthrough:** `docs/player/join.md` is now the real step-by-step page for players:
  the Cloudflare Access email code, Foundry's join page, leaving and switching user, the read-only
  player page, Discord, and a longer "if it doesn't work" table, with three pictures. The "Walkthrough
  to come" note is gone. The real domain stays out of the public page; the GM sends the address.
- **After each session, removing a player's data:** the GM passes the request on to whoever set
  up the tool; the steps name the Pi's bridge service, and the Obsidian notes catch up by
  themselves when the bridge writes the GM vault, so the export command is only for an
  immediate rebuild (D-094 R5).
- **Part C guide matches how it was really set up:** `docs/dev/REMOTE-ACCESS.md` uses Cloudflare's
  new "Cloudflare One" menu paths, adds the missing One-time PIN step (Integrations, Identity
  providers), the `http://` in the route's Service URL and the "Validate the Access JWT at the
  tunnel" option (a 403 after the email code means a wrong AUD tag), and runs stage 12 once with the
  public name. `docs/dev/PI-SETUP.md` Part C now describes the token model (set with
  `set-tunnel-token.sh`) instead of "log in once".
- **Part C guide matches what was really set up on 2026-10-14:** no stage 5 rerun for the dashboard,
  the dashboard application also carries the players' policy (players get `/player`), the
  Tailscale-only GM link, instant auth set the same on both applications, removing a player also
  removes `cogm` when the players' policy is shared, the service token secret is shown once (Rotate makes a new one), and a 403 can
  also be a wrong team name. The GM's Obsidian guide explains the Add secret dialog and where the GM
  token comes from, with no password manager.
- **Player users in the real world:** `Ask`, `David` and `Sebastian` exist as Player users without a password, because Cloudflare Access is the lock since the router forward went. The join page and the Part C steps say so instead of telling players to type a password.
- **Player character guide matches a real run:** `docs/player/make-a-character.md`
  now carries the ten snags found when a player built a level-1 character on the test server: the
  Character Name box starts as the player's own name, two windows open at first join, a blank panel
  for about 5 seconds after Complete, the Magic Initiate spell picker (pick "PHB 2024", the
  class filters are locked on for Cleric, Druid and Wizard), only the gold amounts need a click on the
  Equipment tab, a skill picked twice loses a proficiency, wizards get no spellbook, and the cosmetic
  oddities. Two new pictures (the name box, the spell picker). The join page notes the two windows
  and marks the walkthrough as waiting for the game server.
- **Player guides for session 0 (D-097):** "Join the game" (the address, the email code, the
  Foundry login, Discord) and "Make your character" (a level-1 character with Actor Studio from the
  2024 Player's Handbook, step by step, with a check of the finished sheet), tested as a player on
  the Strahd test copy.
- **Prepare session 0 (GM):** the one-time world setup (a user per player, Create Actors for
  players, Actor Studio on the Player's Handbook packs, its spell and equipment steps) and the
  night itself.
- **Recording consent in the player guide:** recordings need each player's written yes, are kept
  until a player asks (D-097 replaces the 14-day delete of D-072), and the path through Discord,
  the Pi and the PC is spelled out.
- **Player character guide:** the alt text of the spell picker picture says "most spells" are listed once per book, as the text above it does.
- **Fixes from the deep review:** the GM's before-session checklist no longer tells Danni to run `npm run dev:cogm`; the player guide says the player page is live behind Cloudflare Access; the join page opens with "phones are for reading, not playing" and "give Danni your email first"; session 0 prep starts with collecting the players' emails; the remote-access docs say a GM's email code also opens Bridge control (D-126).
- **Wiki v1 (D-097):** a MkDocs Material site built from `docs/gm` and `docs/player`, the same
  pages as the dashboard help, with the GM coach zip as a download on its page.
  `npm run wiki:stage` stages the pages (links to the rest of the repo become GitHub links, the
  nav follows each README), and the new Wiki workflow builds it with `--strict` on every docs change and keeps
  the site as the artifact `wiki-site`. Publishing on GitHub Pages waits for the repository
  variable `WIKI_PAGES`.
- **Your first hour as GM:** a new GM page with a set reading order through Foundry's own
  knowledge base for the basics and our pages for the tool.

### Fixes

- **Assistant GM no longer burns CPU:** the headless browser redrew the endless "Game Paused" banner
  animation 60 times a second even with the map canvas off, which kept Chromium's gpu process near
  one core on the Orange Pi. The browser now lets every CSS animation run once and stop (PC test:
  gpu process 15 % down to 0.2 % of a core; the bridge link works as before).
- **Recent Changes no longer fails after a bulk delete:** a day's change journal could grow past
  what Node holds in one string (the test kit deleted 13,000 actors in a day: 550 MB, each delete
  with the actor's data), and `list-changes` and the journal pump then failed ("Invalid string
  length", a 422 on every Recent Changes call). The bridge now reads journal and session files
  line by line, and the history holds at most the journal's size cap
  (`FOUNDRY_AI_CHANGE_JOURNAL_MAX_MB`, 64 MB) of the newest records; when it leaves older ones
  out, the list says from when it is complete and a rewind stops there. A day's journal file
  that grows past the cap keeps its newest half (retention never removed the newest file, so a
  heavy day grew without limit, on the Pi's SD card too). Both caps leave an action out whole,
  never in part, so Undo never puts back only some of a bulk change.
- **Changes window: Undo works on a reveal:** a Tarokka or handout reveal (a change that also wrote the AI Tool's own data) was offered Undo in the Changes window but refused with "undo it with undo-change". The window now asks for the usual confirm and undoes it with the plain undo, which puts the vault back and refuses on a conflict. The refusal that Claude's planned undo still gives for such a change now names the Changes window and the dashboard's Recent Changes as ways to undo it. The test kit's control sweep now requires the window to undo both reveals.
- **Dashboard Recent Changes, Everyone tab:** the same reveal rows now undo with the plain undo (after the tab's confirm) instead of the planned undo's refusal.
- **`get-character-entity` works on dnd5e 6:** the tool now asks the module for the one item or
  effect (a new `getCharacterEntity` query) instead of reading pf2e fields (traits, action
  types) out of the whole character. Items come with their dnd5e details (spell level and school,
  rarity, quantity, equipped, attunement, uses left) and their activities as the sheet shows them
  (activation, range, target, to-hit, save DC, damage), plus the description and the full system
  data. The character resolves as in `get-character` (partial names, a token on the current
  scene first). A module older than the bridge gets a "update the module" hint.
- **`demo:compose` checks the take frame rate up front (#342 round 2 lows):** a take that is not 60 fps, or whose rate cannot be read, now stops the run in `preflight` before the first encode instead of after the earlier chapters are built. New tests cover the chapter id and cut name rules, the repo guard for `--out`, `preflight` and the frame-rate check, and `DEMO-RECORDINGS.md` says that an apostrophe in the output path is a hard stop (pass `--out`).
- **The bridge control port ignores web pages:** a web page in the GM's browser can POST to
  `127.0.0.1:31414` without a preflight, and a JSON line in the body would have run as a tool call
  (review of PR #344, M1). The control channel now closes the connection when the first line is not
  a JSON object, or when a line that is not JSON looks like HTTP. The stdio wrapper, dashboard,
  tunnel ping and test kit all start with a JSON line and are unaffected.
- **A large control reply no longer drops the dashboard's channel:** a single tool result over 1 MB
  (for example `get-play-stats` in a world with a long play log) made the dashboard log "Control
  buffer overflow" and reset the control connection, failing every pending request. The size limit
  now applies only to one unfinished line and is 32 MB, so big replies arrive in many chunks and
  resolve; a line that never ends still resets the connection, and the log now says how large it was.
- **`get-play-stats` works on a very long play log:** with a few hundred thousand records it failed with
  "Maximum call stack size exceeded" (the stats and the Obsidian export spread whole logs into one
  call). They now loop instead.
- **Dead wire-protocol schemas removed:** 11 Zod schemas in `shared/src/protocol.ts` that nothing parsed
  (control request/response, call-tool params, tool result, the Foundry-link frames, bridge-hello and
  module-reply) are gone. The TypeScript types, the frozen strings and the two schemas the code really
  parses (`module-hello`, `module-request`) are unchanged, so the wire does not change.
- **Test mock ids:** the Foundry mock's `randomId` no longer repeats ids for a long type name.
- **dnd5e 6 self-centred spells:** a spell that targets the caster and has an area (Detect Magic,
  Globe of Invulnerability) reads "self" plus its area again, not "area".
- **Compendium search summaries work again:** dnd5e's compendium index holds no spell, weapon
  or armor fields, so `search-compendium` summaries were only "spell from Spells". The module now
  indexes Item packs once with those fields, so summaries show spell level ("Cantrip", "Level
  1") and school, weapon damage, the AC of armor and shields ("AC 16", "AC +2"), rarity and
  price. dnd5e 6 keeps armor as `equipment` with an armor type, so `get-compendium-item` now
  lists the armor type, AC, strength requirement and stealth disadvantage (the old `armor` item
  type matched nothing). The `search-character-items` type and category hints list dnd5e 6 item
  types.
- **Item properties and activities in tool output:** dnd5e 6 keeps item `properties` in a Set
  and `activities` in a Collection, which tool output turned into `{}`. They now come through as
  arrays (weapon properties, stealth disadvantage, each activity's data).
- **dnd5e 6 spells:** the "My character" sheet and the character tools no longer show innate,
  at-will and ritual spells as unprepared; prepared and always-prepared spells read dnd5e 6's
  `method` and `prepared`. Class spell lists group spells by the class that grants them
  (`sourceItem` "class:wizard", subclasses resolved to their class), so they no longer all
  land in "general"; spells from species or feats show under "Other Spells" instead of
  vanishing, and each class entry carries its spell save DC and attack bonus. Subclass
  casters (Eldritch Knight, Arcane Trickster) get their own class entry from the subclass's
  spellcasting. NPC spells read as ready (NPCs never prepare; dnd5e 6 stores their
  feat-granted spells as unprepared).
- **dnd5e 6 resources:** a character's hit die type is read from its class items (it was
  empty for player characters; a multiclass shows "d10/d8"), NPC hit dice read the numeric
  die, and recharge abilities read as "recharge 5-6" from `uses.recovery`.
- **dnd5e 6 cleanups:** the play log drops update paths dnd5e 6 never sends (`uses.value`,
  `hitDiceUsed`), and the creature index stores the biography text instead of dnd5e 6's
  `{value, public}` object, so creature search results carry a text description. The
  description is plain text (no tags or secret blocks), and existing creature indexes
  rebuild once (index version 1.2.0).
- **dnd5e 6 spell targets:** spell results from `get-character` and `search-character-items`
  read dnd5e 6's `target.affects`, so single-target spells show their target again ("3
  creatures" for Bless, "1 creature" for Charm Person, "self" for Shield); area spells keep
  "area" plus the size ("20-ft sphere"), and a counted target inside an area keeps its count.
- **dnd5e 6 cleanups:** dropped reads of fields dnd5e 6 does not have: the creature index's
  old CR, type, size, HP, AC, spellcasting and legendary fallbacks (and the `creature` actor
  type), the character entity lookup in `system.actions`, `attributes.spelldc`, the `armor`
  item type (armor is `equipment`; tools and containers now count as equipment in item
  search) and item-level `system.activation` on stat block features.
- **Two flaky mcp-server tests under load:** the prep digest test no longer gives the prep notes a 200 ms deadline, and the many-notes mirror scan test has its own timeout.
- **During on narrow screens:** below 1080 px an old grid rule from the first Before/During/After
  screen named areas the During cards no longer use, so Recent Changes, Handouts and Party stacked
  on top of each other (at 390 px the Party drawer covered the Recent Changes header). The rule is
  gone; every layout keeps its own order at 390 px, 768 px, 1000 px and desktop widths, and a test
  checks that every During grid rule names each card.
- **Edit guard lows (from the #358 round 2 review):** the shell edit guard no longer denies a script that
  reuses a loop variable name for something else (`for f in [...]`, then `f = tmp path`), and a heredoc
  redirect target is checked against the working directory at its own position on the line, so a
  `cd` after it on the same line no longer counts. Each has a test that fails on the old hook.
- **Item rarity reads as a label in compendium search summaries:** an item's summary says
  "Very Rare" instead of dnd5e's key `veryRare` (all six dnd5e rarities). It also reads the
  `rarities` list that dnd5e 6 source data holds, so world items keep their rarity too.
- **The player page CSP stays on the player page on a well-used NTFS disk:** the dashboard
  recognizes a static file by its id as well as its name, and NTFS ids above 2^53 lost their low
  bits as numbers, so `player.js` could share `player.html`'s id and get its CSP. An id outside the
  exact range is now confirmed with a bigint stat (`static-headers.test.ts` failed 2 tests on one
  PC; CI passed).
- **An apply that was never sent fails at once:** when Foundry is not connected, a guarded change no
  longer waits up to 2 minutes (holding the write lock, so queued changes waited too) and then says
  it "may or may not have been applied". It now says the change was not sent and nothing was
  applied; the plan stays pending.
- **Undo from the Changes window or the dashboard goes through the same undo guard** as the Undo
  tool: session notes whose Recap was revealed or whose pages the GM edited are no longer deleted
  that way. Undoing a put from there also sends the notes back to staged.
- **Session notes get the same journal id on every put:** an earlier put whose answer was lost no
  longer produces a second journal; the next put meets the first one, stops the automatic retries
  and tells the GM to look in the "Session notes" folder.
- **Applying a plan twice says "already applied"** (with the change id) instead of "plan expired".
- **Recorder survives a full disk, a crash and a quick restart:** every recording file now has an
  error handler, so a full disk or a permission error no longer kills the bot; the channel and the
  owner get a message and `/record stop` warns that the recording may be incomplete. A `/record stop`
  then `/record start` in the same minute gets its own folder (`...-discord-2`) instead of
  overwriting the first run's tracks. On startup the bot converts any recording a crashed run left
  raw (no `convert-report.json`, untouched for 10 minutes) and tells the owner.
- **Session notes no longer publish raw scenes as finished:** a scene Claude could not write (PC
  asleep, network drop, not logged in) used to be saved as raw text and never retried, and the
  hollow notes were staged into Foundry. Now it is retried on the next passes (up to 3 runs, then
  accepted raw), the session summary waits until every scene is written, and `session_notes run`
  exits 76 meanwhile. Notes cached raw by an older run are tried again.
- **A killed notes pass no longer blocks the next ones for 6 hours:** `auto.ps1` checks that the
  PID in its lock file is still running.
- **Each run's outcome is written to `notes/status.json`** (done, paused, incomplete, failed or
  waiting for the bridge) by `session_notes run` and by `auto.ps1` for transcription, run and
  publish failures. Showing it on the dashboard is a later item.
- **`speakers.json`, `names.txt`, `timeline.jsonl` and the approval file** are read with a byte
  order mark tolerated, so a file saved by Windows PowerShell 5 or old Notepad no longer crashes the
  run.
- **`get-character` spells and creature type:** `stats.spellcasting.hasSpells` now follows the
  actor's spell items (and real spell slots) instead of the spellcasting ability, which the 2024
  monsters set on every NPC (a Wolf has one) while real casters can have spell items and no ability.
  An unset creature type is left out of `stats` instead of showing as `{}`.
- **Green flakes lows (from the #360 review):** on Windows `npm run green` now prints a first line that says
  which Node the steps run on (`steps on Node 22 (<folder>)`, or that no portable Node 22 was found), and
  the Node 22 pin sets exactly one PATH key even when the parent process hands over both `PATH` and `Path`.
  Two comments in the co-GM dashboard tests and `app.ts` now say that the stream tests rely on the order of
  the snapshot events, and the prefs test comment describes what it really checks.
- **A guarded update that Foundry quietly drops now fails and is undone:** after each update the
  module checks that a token's position and size (x, y, width, height, depth) are what Foundry
  stored. If a constrained move, a hook or a region made Foundry ignore part of it, the change stops with a
  message naming the path, and what did land is put back.
- **Fit tokens to the map's scale (follow-ups to #418):** the size also sets the token's depth; a
  whole-scene fit skips party and encounter actors that have no creature size; a token that is
  already the right size but not locked shows "already 0.25 squares; locks the size"; the
  `plan-token-change` description says "every creature" and that a 2.5 ft scene makes tokens larger.
- **Combat strip on another scene:** Damage, Heal, Condition and Clear on a picked combatant now
  work when the fight runs on another scene than the one being viewed. The module also looks the
  token id up among the combatants of the fight the strip shows (by id only, never by name).
- **Live Feed:** the event list is a keyboard tab stop only when it scrolls.
- **Help pane:** after a link to another guide, keyboard focus stays in the pane instead of
  dropping to the page.
- **Undo leaves no empty objects in the vault files:** undoing a Tarokka link, a reveal or a first
  import no longer leaves an empty `{}` per card or page in `gm/tarokka-config.json`,
  `gm/reveals.json` and the other vault files. Readers treat a missing object like an empty one.
- **Hook test timing:** the guard-shell-edits "100 KB single token" speed test takes the best of three runs, so a busy machine no longer fails it while a really slow hook still does. The denied list also covers `p = p.replace(...)` on a loop variable.
- **Hook timing tests:** the cd-chain check in `guard-shell-edits.test.mjs` and the two speed checks in
  `warn-control-bytes.test.mjs` now take the best of three runs against their caps, through one shared
  `bestMs` helper (`.claude/hooks/best-ms.mjs`), so a busy machine no longer fails them.
- **Assistant GM browser runs at low priority on the Pi (I-098):** the `foundry-ai-tool-gm-browser`
  service now has `Nice=10` and `CPUWeight=20`, so its headless Chromium never competes with
  Foundry's main thread on game night. It takes effect when stage 5 is next rerun on the Pi.
- **Docs:** the dashboard guide no longer says plans can come from Obsidian (that is not built).
- **Bridge link (#184 review lows):** a bad `capabilities` list in a module hello (over 50 entries,
  an entry over 100 characters, or the wrong type) now costs only the capabilities; the hello still
  counts. A non-active socket is served a `module-request` only when its hello names the same world
  as the active link.
- **Change journal test no longer ages out:** the pump tests used the real clock against records dated 2026-10-06, so once that day was 7 days old retention removed the files and 18 tests (and CI on every PR) failed. The tests now give the pump a fixed clock.
- **`use-npc-activity` acts on the token, not the world actor:** on an unlinked token (a boss placed
  from the sidebar) a legendary action or a limited use was spent on the world actor, so the token's
  own pips and the dashboard never changed. The tool now looks for a token on the current scene first
  (by token name or id, or the only token made from the given actor's name or id) and falls back to
  the world actor. Damage, healing and conditions resolve their targets the same way, so an actor id
  from the dashboard's picker now reaches a lone unlinked token there too.
- **`get-character` reads that token too:** after a boss spent a legendary action, the sheet still
  showed the world actor's full pool. It now uses the same rule (a token on the current scene by
  name or id, or the only token made from that actor), so the sheet matches what was spent. Several
  tokens from one actor still read the world actor.
- **A dashboard test no longer depends on the checkout's file ids:** the "Open in Foundry" page
  header test passes on a Windows checkout whose file ids are above 2^53, as it already did on
  Linux and in CI.
- **No console error when ownership is removed or undone:** taking a player's ownership level
  off an actor or page (undoing "give Player OBSERVER", hiding a handout from chosen players) no
  longer logs "ownership: is not a mapping of user IDs and document permission levels" in
  Foundry 14. The module now always replaces the whole ownership map instead of first sending a
  per-key deletion that Foundry 14 rejects; the result is the same as before.
- **Node 22 is the floor everywhere (PB-09):** `engines.node` is `>=22` in the root, dashboard and
  bridge packages (and the LiveKit recorder), the standalone bridge zip says Node 22, the Docker
  image is `node:22-slim`, and the client installer bundles Node 22.23.3 (was 20.12.2). The installer
  build now checks the downloaded Node zip against a pinned SHA-256 and stops on a mismatch. The
  bundled bridge and client are built for the `node22` target, and `@types/node` is the 22 line.
- **Pi scripts lows, round 3 (#354 review):** the second `revert_running` check in stage 15 CONFIRM now has its own container scenario (`confirm-revert-starts`: the revert service starts while CONFIRM stops the timer, no marker); `player-run.mjs` refuses the live world by name and before it makes a temp folder, so a refused run leaves nothing behind; the kit-session teardown notes say "timezone change" instead of "clock step", because `STAMP_EPOCH` fixes DST and timezone changes only.
- **Pi scripts lows, round 4 (from the #355 review):** the `confirm-revert-starts` container scenario
  clears the command log before `CONFIRM=1`, so the "revert timer was stopped" check in
  `ssh-keys-only.test.mjs` can no longer pass on the stop logged by the first run. The player-run
  comment now says the temp folder is made after the refusals that need no browser, and the world
  refusal message is built in one place.
- **A player who opens the dashboard address lands on the player view:** with the player/GM split
  on, a player (a player token, or a Cloudflare Access email outside `GM_EMAILS`) who opened the
  dashboard root or `/next/` got the GM page with nothing in it. Both pages now ask the server for
  the role and send a player to `/player`, taking their player token along. A visitor turned away
  without a token who has a player token saved goes there too. The GM page is unchanged for the GM,
  and a GM whose saved link is stale stays on it: `/api/state` marks a token it does not know
  (`unknownToken`).
- **Pre-flight findings stay open:** when a pre-flight run finished, the drawer redrew the
  "N finding(s)" list closed, so a GM who had opened it saw it snap shut. An opened list now stays
  open across the redraw (a closed one stays closed). Found by the test kit.
- **Python tests in CI (D-109):** a new `python-tests` job runs the 19 test files of the Python tools under `tools/` (narration, session notes, session pipeline, transcriber; 218 tests) on Python 3.12 with pytest, numpy and ffmpeg. No model runs: the model packages are imported lazily and fakes stand in. Every `tools/<name>/` with a `pyproject.toml` and a `tests/` folder is picked up by itself.
- **get-compendium-item shows the same rarity as the search:** the item detail gives the label
  ("Very Rare") from `rarity` or dnd5e 6's `rarities` list instead of the raw key, and a blank
  `rarity` no longer hides a filled `rarities` list (search summary and detail).
- **Secrets on the "My character" sheet:** a secret block with another section inside it no longer
  shows its tail to the player. The module now drops secret elements with everything nested in
  them (any tag with a `secret`, `gm-only` or `gm-note` class, and `secret-block`), plus HTML
  comments (#155 review point 6).
- **Combat strip on a duplicated scene:** Foundry keeps token ids when a scene is copied, so a strip
  pick on scene A could land on the token of a viewed copy. The live plan now refuses an id that is a
  different token in the fight than on the viewed scene, names both scenes, and says to view the
  fight's scene to hit its token, or to name the token to hit the one on the viewed scene.
  (Backlog: strip-pick; #343 review L2)
- **`live:sweep` clean-up noise (#331 round 2 L1, L3):** the clean-up no longer reports a FAIL line when the handout page it wanted to unqueue is already out of the reveal queue, and the coverage test reads the tool lists of `tool-sets.ts` without being cut off by a `]` inside a comment.
- **A Tarokka reveal can no longer publish a card from a reading that was replaced.** If the
  reading changed between planning a reveal and applying it (Claude dealt a new one, or a second
  dashboard tab or the Foundry window imported one), the apply wrote the old card's text to the
  players' journal and marked the position revealed in the new reading. A re-reveal (updating a
  page already shown) had no check at all. The reveal plan now pins the reading it was made for
  and that position's card (a re-import of the same deal can change one card), and the apply
  refuses with "Conflict, nothing was written: tarokka.json current.readingId changed since" (or
  the card's path); plan the reveal again. This covers the dashboard, Claude and the Tarokka window
  in Foundry.
- **Guarded writes can pin vault values (`vaultChecks`).** A plan can name GM vault values it was
  built on. They are checked when the plan is made and again at apply (nothing is written in
  Foundry or the vault when one changed), but they are never written: no line in the confirm
  window or Recent Changes, nothing in the audit entry, nothing for Undo, and a file that is only
  checked is not rewritten (no Obsidian mirror churn).
- **Dashboard theme saves no longer race:** two tabs choosing a theme at the same moment could
  trip over the shared temporary file; saves now run one after another, like the layout choices.
- **Tool counts that cannot drift:** the README table said the core set has 20 tools when it has 22, and two code comments still carried tool counts and sizes from before the catalog shrank. The comments no longer hold numbers, and a new test checks every tool count and size in the README and in the tool-sets reference against the real catalog, so a stale number fails the build.
- **Merge gate lock without hard links:** when hard links are missing, `acquireLock` now copies a moved lock back with an exclusive create and prints the lock-race warning if a third run took the slot, instead of renaming over that run's lock (#385).

### Orange Pi (D-068)

- **GM scripts on the Pi:** `gm-script.sh` runs one GM script (a local file on the Pi) in the
  running world as the Assistant GM, so world changes that need a GM in the browser (a module's
  own import, placing map pins) work without anyone typing the Gamemaster's password. A dry run
  lets only known reads through (an allow list, checked in the page and again on Foundry's socket) and
  lists everything it held back; a real run needs a passed dry run of the same file first. The
  bridge link stays down while a script runs. Every run logs the file, its sha256 and the result
  to the journal and keeps a copy of the script. Nothing over the network can start one. The
  Assistant GM's service mode is unchanged.
- **The remote-command guard closes the older gaps the PR #146 review found:** ssh written another
  way (`bash -c 'ssh ...'`, `/usr/bin/ssh`, `"ssh"`) is checked, and
  `ssh localhost "ssh foundry-pi ..."` no longer passes as a localhost-only command. A command word
  behind a wrapper counts (`sudo -n reboot`, `nohup reboot`, `then reboot`, `timeout 10 reboot`,
  `env A=1 userdel x`). `rm` options after the path count (`rm /srv/data -rf`), which also catches
  `rm --interactive=never -rf /etc` (it passed before). A recursive `chmod`, `chown` or `chgrp` of
  any path outside our own folders asks (`chmod -R 777 /etc/ssh`, `chown -R x /usr/lib`), and
  `/usr/*` is denied like `/usr`. `chmod`, `chown`, `chattr` and `install` on a critical file in
  /etc ask, and writes to /boot ask (`sed -i ... /boot/dietpiEnv.txt`). Network changes ask
  (`ip link set eth0 down`, `ifconfig`, `ifdown`, `nmcli ... off`, `tailscale down` or `logout`),
  and so do SSH and network services stopped through `systemctl stop "ssh"`, `service ssh stop`,
  `/etc/init.d/ssh` or `pkill sshd`. `apt-get -o X=y remove` also asks. Every new check runs in
  linear time (the 50,000-character test has 32 new shapes). The old and new guard were compared on
  about 43,000 commands (hand-written, generated and the new shapes) plus the 38 ssh lines in
  PI-SETUP and the Pi scripts: no decision got looser, and the stage scripts and drill commands
  pass as before.
- **The remote-command guard checks long commands in linear time:** the regexes that re-read the
  rest of a line from every possible start (`rm -rm -rm ...`, runs of newlines, `(`, `;`, `$(` or
  quotes, `sed -i...`, a `cat` with no pipe after it, many `.sh` names) are replaced by scans that
  read each stretch once. A crafted 50,000-character command took up to 36 s before (a hook past its
  timeout lets the command through); now every check takes a few milliseconds, and tests hold it
  under 200 ms.
- **More ways to delete everything are caught:** `cd / && rm -rf *` (a relative delete is resolved
  against an earlier `cd` in the same script), `find / -delete` and `find ... -exec rm` (by start
  path, like `rm`), `xargs rm` (asks), `rm -rf -- /` and `rm -rf --interactive=never ~` (deny now,
  like `rm -rf /`), and paths that only reach / or a system folder after `..`, `//` or `/./`, or
  through a wildcard in the first folder (`/e*c`). Every path of an `rm` is checked, not only the
  first. `rm -rf *`, `.` or `..` with no known folder, and deletes in the home folder (`~/x`), ask.
  A comparison of the old and new guard on about 41,000 commands (the review's hand-written cases
  and generated ones) found no decision that got looser; the stage scripts and the rebuild drill
  commands pass as before.
- **The remote-command guard** (`.claude/hooks/guard-remote-commands.mjs`) lets commands through
  whose only ssh, scp, sftp or rsync target is this machine (`127.0.0.1`, `localhost`, `::1`), so
  stage scripts can be tested against an SSH server in the ARM64 test container; a jump host, a
  proxy, a `HostName` override or any other target keeps the guard on. It also asks now when a
  script keeps the `authorized_keys` path in a variable.
- **Kit session (strahd-kit test run):** a new reviewed Pi script, `kit-session.sh`, sets up the throwaway world
  `strahd-kit` so a player can make a level-1 character in Actor Studio as the passwordless user `Kit Player`
  (`MODE=up`), and afterwards deletes that user and the actors it owns and puts Foundry, `options.json` and the
  Assistant GM browser back (`MODE=down`). It never touches `curse-of-strahd`, keeps copies of the world's settings,
  users and actors, and undoes itself if anything fails. Tests: `scripts/pi/kit-session.test.mjs`, with an ARM64
  container run like stage 13's.
- **Stage 4 turns Tailscale DNS off on the Pi:** a DHCP lease renewal emptied `/etc/resolv.conf`,
  Tailscale rewrote it with no upstream resolver, and from then on every public name failed on the
  Pi (github.com for a stage 5 build, apt, a Discord reconnect for the bot). Stage 4 now runs
  `tailscale set --accept-dns=false`, so the Pi asks the router for names; Tailscale itself, SSH and
  the tailnet shares are unchanged. The Pi needs no tailnet names. Applied by hand on the Pi on
  2026-10-06 with the user's OK.
- **Stage files are readable by the services again:** stage 9's SSH logging wrapper set `umask 077`
  for its log and passed it on to every command, so a stage 5 build on 2026-10-06 came out root-only
  and the bridge (it runs as `foundry`) could not start. `lib.sh` now sets `umask 022` for every
  stage, and the wrapper keeps 077 for its own log and saved scripts only, giving each command the
  session's umask back (checked in an ARM64 Debian container).
- **Stage 9 swaps its wrapper in one rename:** it used to rewrite the wrapper in place while the SSH
  session running the stage was executing it (bash reads a script as it goes), and checked the
  syntax only afterwards. The new wrapper is now written beside it, checked, then renamed over it.
- **Stage 12 also needs Foundry's administrator password (#308 review):** without one, `/setup`
  would be open to anyone past Cloudflare Access. The stage and `gm-passwords.sh` check that
  `Config/admin.txt` is there (the file is never read). The GM check now fails when there is no
  worlds folder, removes its copy of the users databases even when a run is cut off, and copies a
  symlinked users folder instead of opening it in place. The docs say to rerun the check after
  adding worlds or GM users, and explain the "no Gamemaster" refusal.
- **No tunnel while a GM has no password (#273):** stage 12 now checks every world on the Pi first
  and stops, before it installs anything, while any Gamemaster or Assistant GM user has no password
  or a world has no Gamemaster (its next launch would make one with no password). It names the world
  and the user, never a password hash. `gm-passwords.sh` runs the same read-only check on its own.
  On the Pi on 2026-10-10 all four worlds passed.
- **Pi kit follow-ups (after the first live kit session, 2026-10-13):** the health check (`1-health.sh`) warns
  "kit session up since" plus the time while a kit session was never taken down (Foundry would launch `strahd-kit` on game
  night). Stages 11 and 13 now change `options.json` as the `foundry` user through a temp file and a rename, like
  `kit-session.sh`, so root never writes through a folder the foundry user owns. The nightly backup (stage 6) leaves out
  the Kit GM browser profile like the Assistant GM's. The test kit docs now say the Pi target's `host` must be the Pi's
  full Tailscale name (the dashboard answers anything else with HTTP 421) and that the dashboard token file is optional.
  The stage scripts are changed in the repo only; they are deployed on the next reviewed stage run.
- **The kit session gives the kit a GM:** `kit-session.sh MODE=up` also makes the GM user `Kit GM`
  in `strahd-kit` with a generated password (kept in a root-only file on the Pi), enables the bridge
  module there, makes `Kit GM` the bridge user and starts a transient headless browser that joins as
  `Kit GM` and holds the bridge link (the real Assistant GM browser stays stopped, as before).
  `MODE=down` stops that browser, resets the bridge user, deletes `Kit GM` and removes the password
  file and the browser profile. A failed or dropped `MODE=up` puts everything back.
- **Rebuild drill** (`scripts/pi/rebuild-drill.ps1`, section "Rebuild drill" in `docs/dev/PI-SETUP.md`):
  one command rebuilds the Pi in an ARM64 Debian 13 container on this PC, never touching the Pi. It
  reads the newest snapshot of the restic copy in `E:\PiBackup` (read-only, `--no-lock`), runs
  stages 1 to 3, restores the snapshot, runs stages 5 to 8, starts Foundry, the bridge and the
  dashboard from the unit files the stages wrote, and checks the result (about 10 minutes, most of
  it stage 5's build; the timings are in the guide). Stage 4 (Tailscale login) and stage 9 (SSH log)
  need a person and a real Pi and are skipped.
- **`scripts/pi/drill/restore.sh`:** the restore step of a rebuild: the newest snapshot into a
  staging folder, copied into place with the old `foundry` user's owners fixed. The guide's runbook
  for a real rebuild uses it.
- **What the drill found, in the runbook:** restore before stage 6 (otherwise the restored
  `restic-pi.pass` does not open the new repository); the Foundry licence is bound to the host name
  `foundry-pi`; the `foundry` user id can change; the drill leaves out Syncthing's device key so a
  container never runs with the real Pi's identity; a restore on Windows exits 1 over one Chromium
  symlink.
- **Drill and runbook safety:** `restore.sh` stages in `/var/lib/foundry-restore/restored` (override
  with `STAGE_DIR`), removes it on exit even after a failure, and puts stage 9's `ssh-log` folder
  back to root only after the `chown`. The runbook copies the PC repository into
  `/var/lib/foundry-restore` (so the cleanup passes the SSH guard hook), adds stage 9 and
  `ssh-keygen -R` after a reflash. `rebuild-drill.ps1` restores the caller's restic variables, stops
  the container even when a stage fails, and says at the end where the restored secrets are left.
  The drill's check compares the Syncthing device certificate with the restored one.
- **Stage 9, a log of SSH commands** (`scripts/pi/remote/9-ssh-log.sh`): every login with the PC's
  key runs through `/usr/local/sbin/foundry-ssh-log` (a `command=` prefix on the key line;
  `sshd_config` is not touched), which writes one line per command to
  `/var/lib/foundry-ai-tool/ssh-log/ssh-commands.log` and keeps a copy of every `bash -s` script,
  then runs the command unchanged; sftp and interactive logins pass through. It fails open. Root
  only, rotated weekly, 12 weeks kept. The switch arms a 5-minute timer that restores the old key
  file unless a new connection confirms (`CONFIRM=1`); `UNDO=1` removes the prefix again.
- **`set-discord-token.ps1`** sends its script as `bash -s -- no-log`, so the log records the
  command but never its input (the token).
- **Stage 11 follow-ups before the first real push:** `world-refs.mjs` matches secret words only in a
  setting's own name (after the module id), so module names like vtta-tokenizer no longer count; a
  name that is or ends in token or key, or holds credential or private key, always counts, with a
  short safe list (`core.defaultToken`) instead of a pattern. An active ddb-importer gets its own hint
  (switch it off in the world after the import). A failed stage 11 run puts back only what was
  running before it (Foundry, the Assistant GM browser), instead of starting both.
- **Stage 11 and `push-world.ps1` move the Strahd world to the Pi:** `scripts/pi/push-world.ps1` builds
  one checksummed `.tar` of the world, its private modules and the `ddb-images` and `tokenizer` folders
  it uses (found by `scripts/pi/world-refs.mjs`, which scans the world and the module packs for asset
  paths and stops on a missing file, a module that is not in the bundle, or a secret-looking setting)
  and uploads it to the Pi; `scripts/pi/remote/11-world.sh` checks the tar before extracting it,
  installs it, keeps old copies in `prev-<time>`, never replaces an existing campaign world without
  `REPLACE_WORLD=1`, resets a `strahd-kit` test copy, generates a root-only GM password file per
  world and provisions each world like stage 5. ddb-importer, env files and the D&D Beyond cookie
  never travel. Tested in the ARM64 container with a fake world, including crafted bad bundles.
  The PR review added: a secret word (cookie, token, secret, password, key) in a setting name is
  always a problem, whatever `-AllowSettingKeys` says; paths are checked with their exact letter case
  (Windows ignores it, the Pi does not); modules active in the world but not shipped, and a GM user
  with a password, stop the push; both scripts follow the 20 percent free space rule (warn below
  20, stop below 5); stage 11 puts `options.json` back and restarts Foundry when a run fails, and
  copies changed same-name images to `prev-<time>` before the merge.
- **Stage 11 takes a second world (D-118):** `LAUNCH` may name a world that is already installed, so
  the Frostmaiden training world goes in while Foundry keeps launching the campaign. `EXTRA_GM_USER`
  adds a second full GM with its own generated password to the world's env file, once; another name
  already in the file, or one equal to the world's GM or the Assistant GM, stops the run before
  anything changes. The `strahd-kit` test copy is the default only for `curse-of-strahd`: any other
  world must set `KIT_WORLD`. The push-back module check keeps the Pi's copy when the numbers match
  but a pre-release suffix differs (1.2.0 and 1.2.0-rc1), and the summary masks module versions.
  Stage 13 follows the same `KIT_WORLD` rule.
  `push-world.ps1 -PiModules` names modules the Pi already has so a second world does not ship them
  again; stage 11 refuses the bundle if one is missing on the Pi or is also in the bundle.
  Another `WORLD` must also set `LAUNCH` (not empty), `KIT_WORLD` may not be `curse-of-strahd`,
  `strahd-kit` or the `LAUNCH` world, a bundle for any world but `curse-of-strahd` that ships modules
  needs `SHIP_MODULES=1`, an extra GM name with a space at either end is refused, and a failed
  provisioning is retried by a plain rerun (a `world-<id>.pending` marker is written for every world
  of the run and stays until that world's provisioning worked). `push-world.ps1 -PiModules` records each
  module with the PC's version (`pi-modules: id@version`), and stage 11 refuses a bundle when the Pi's
  copy is older than that. The printed push-world command for another world carries
  `KIT_WORLD= LAUNCH=curse-of-strahd`, and `-Modules ''` means no modules.
- **Stage 13 tests in the repo (#232 follow-up):** `scripts/pi/player-creation.test.mjs` checks the
  settings script against a fake `game` (usage-tracking off for every user, a second run changes
  nothing) and runs the stage in an ARM64 container with stand-ins for systemd: the downgrade guard,
  an unreadable `/api/status`, services that were off, and a failed Assistant GM browser start. CI
  runs the container part on the ARM runner (Debian image pinned by digest, one apt retry, a missing
  Docker fails). The settings script now runs its main part through a symlinked path too (it exited
  0 doing nothing), and the scenarios script refuses to run outside a container.
- **Stage 5 drops the dev packages after the build:** `npm prune --omit=dev` removes the compilers,
  test runners, Storybook and linters (#303 alone added about 42 MB) from the Pi's tool build.
  `playwright-core` moves to the root `dependencies`, because the Assistant GM driver and stages 11
  and 13 load it from the build. Older tags that still list it as a dev package keep everything
  (with a warning), and the stage stops before the swap when the build has no `playwright-core`.
- **Stage 5, the tool on the Pi** (`scripts/pi/remote/5-tool.sh`): builds a tag on the Pi
  (default: the newest release tag, see the release-tags entry), copies the module into Foundry from the same build, and runs the bridge, the
  dashboard and a headless Chromium logged in as the Assistant GM user (`assistant-gm.mjs`, role
  Assistant, no canvas) as services. Everything listens on loopback; Tailscale serve shares the
  control port and the dashboard with the tailnet only. `5-check-world.sh` proves the chain in a
  throwaway world `pi-check` (dnd5e, launched by `options.json`, generated passwords in root-only
  files, nothing typed).
- **Stage 6, backups** (`scripts/pi/remote/6-backup.sh`): a nightly restic backup at 04:30 of
  Foundry's data, the tool's storage and its secrets into `/var/lib/foundry-backup/restic` (7 daily
  kept), written as a systemd timer. Foundry stops for the minute or two the backup takes (a trap
  always starts it again); logs, the Assistant GM's browser profile and recordings are left out. The
  repository password is generated on the Pi in a root-only file and never printed.
- **The PC copy** (`scripts/pi/pull-restic.ps1`, task "Foundry Pi restic copy" from
  `register-restic-task.ps1`, daily 12:30 and 15 minutes after logon): copies new Pi snapshots into
  `E:\PiBackup\restic` over SFTP (14 daily, 8 weekly, 12 monthly kept) and once a month checks 10 % of
  the data and test-restores the newest snapshot's worlds. The PC repository's password is generated
  once in `%APPDATA%\foundry-ai-tool`; store a copy in your password manager. No USB drive any more
  (`docs/dev/PI-SETUP.md`).
- **Stage 7, the GM vault and Syncthing** (`scripts/pi/remote/7-vault.sh`): points the bridge's
  Obsidian output at `/var/lib/foundry-ai-tool/obsidian/gm` (`bridge.env` and `dashboard.env`, the
  services restart only when a file changed) and runs Syncthing from Debian as its own service
  (`foundry-ai-tool-syncthing`, user `foundry`, files in `/var/lib/foundry-ai-tool/syncthing`, never
  in Foundry's data folder). UPnP, usage reports and crash reports are off, relays and global
  discovery are on, the web page listens on loopback. The vault folder `foundry-gm-vault` syncs in
  both directions, so the GM's `Prep/` notes reach the Pi's backups. `PEER_ID` and `PEER_NAME` add a
  PC's device and share the folder with it. The Foundry mirror switch stays off.
- **`scripts/pi/setup-syncthing-pc.ps1`:** sets up the receiving PC: a hidden "Syncthing" task at
  logon (it finds the winget `syncthing.exe` at every start, so an upgrade does not break it), the
  same options, the Pi as a device (discovery plus its Tailscale name), the folder at
  `Documents\Obsidian\Foundry GM vault` and the `.stignore`; prints the PC's device ID. `-Remove`
  takes the task away. The Pi runs Syncthing 1.x and a winget PC 2.x (same protocol; the container
  test used 1.x on both sides).
- **Stage 8, the recorder bot** (`scripts/pi/remote/8-recorder.sh`): installs the Discord recorder
  bot from the stage 5 build into `/opt/foundry-ai-tool/discord-bot` (its dependencies pinned to the
  versions that build installed; the previous copy kept for a rollback), checks that discord.js and
  its native part load on the board, makes `/var/lib/foundry-ai-tool/recordings` (2770), writes
  `/etc/foundry-ai-tool/discord-bot.env` from the example when it is missing and installs the
  service from `packages/discord-bot/deploy`. The service stays off until the env file has a token;
  an update stops a running bot first, which closes and converts a recording in progress.
- **`scripts/pi/set-discord-token.ps1`:** asks for the bot token without showing it (and optionally
  the server id), sends it to the Pi on stdin (never on a command line or in a file on the PC),
  replaces only those lines in the env file and starts the bot; it shows only the bot's login line
  from the journal.
- **Plan B push-back, #274 review lows:** stage 11's change check skips the GM named in the
  world's `world-<id>.env` (the one setup provisions), not this run's `GM_USER`. The module version
  compare is a tested helper: `v1.2` and `1.2.0-rc1` read as numbers, and a version that cannot be
  read keeps the Pi's copy with a warning instead of a silent downgrade. PLAN-B.md says the GM and
  Assistant GM user documents are replaced whole.
- **Stage 10, a storage space check** (`scripts/pi/remote/10-space-check.sh`): an hourly systemd timer
  runs `/opt/foundry-ai-tool/space/space-check.sh`, which writes
  `/var/lib/foundry-ai-tool/space/status.json` (free space per filesystem, the jobs that use it, a
  level: low below 20 % free, critical below 5 %) and logs a WARNING or CRITICAL line to the journal.
  `UNDO=1` removes it. The Discord bot and the dashboard read the status file (separate change).
- **The nightly restic backup checks first** (`6-backup.sh`): it runs the checker as its own job,
  records `lastJob`, still runs below 20 %, and is skipped before Foundry stops when space is critical
  (under 5 % free on a disk it uses; no source-size test, since restic stores only changes and the
  repository shares the disk). The call has a 60 second limit and a failing checker only warns. A job
  run changes only `lastJob`, never the disks' levels. Run stage 6 again after stage 10.
- **The PC pulls check space** (`scripts/pi/space-check.ps1`, called at the start of
  `pull-snapshot.ps1` and `pull-restic.ps1`): the backup drive, the Syncthing vault folder and the
  Pi's status (read-only over SSH). Below 20 % free they log a WARNING and show a Windows
  notification naming the disk, the free percentage and GB, and the job; at critical on the
  destination they skip the copy and exit 1. A missing or stale (over 3 hours) Pi status is only a
  warning. `-Test` prints what would be notified.
- **world-refs false alarms (push-world stage 11):** a GM user whose stored password is Foundry 14's
  hash of the empty string (it keeps a hash and `passwordSalt` even with no password) no longer counts
  as having a password; the salt is read but never printed. `nue/defaultscene/*` counts as one of
  Foundry's own files. Strings under a document's `flags.ddb` (D&D Beyond importer metadata such as
  `assets/cos1302.jpg`) are no longer collected. New `--allow-missing a,b*` (and `-AllowMissing` in
  `push-world.ps1`) for a reviewed list of known missing paths: a path that is really missing on disk
  and matches is no problem, is listed and counted in `allowedMissingCount`, and the list is written
  into `MANIFEST.txt`. A `*` needs a root and a folder before it (`modules/*` is refused), a
  wrong-case path stays a problem, and a path in an unknown root is now looked up on disk: one that
  exists (for example under `Data/assets/`) is reported as present but outside the bundle and can
  never be allowed.

### Dashboard (D-080)

- **The README brand is the neutral theme:** Space Grotesk for display text and JetBrains Mono
  for the technical bits (bundled, SIL Open Font License), the hex mark in the header instead of
  the old emoji, the "Foundry AI Tool" wordmark with AI in arcane blue, a faint hex grid under a
  soft blue glow, and the glow on the active tab and layout. The one orange spark stays in the
  mark. The Veil keeps its own fonts and recolours the mark. Applies to the dashboard, `/player`
  and `/me`.

### Security

- **CodeQL findings (first scan, 2026-10-09):** CI runs with a read-only `GITHUB_TOKEN`. Table
  cells in Obsidian notes, the test kit report and the usage log escape a backslash with the pipe,
  so text ending in `\` can no longer split a cell. A character sheet's plain text decodes
  `&amp;` last, so an escaped `&lt;` in a description stays text instead of turning into `<`. The
  tool reference escapes backslashes in descriptions, and now shows their `\"` as written.

### Undo for everything (I-109)

- **A concentration effect stays with the spell that ended it:** when one AI change deletes a
  concentration spell and the next deletes another item on the same actor in the same burst,
  dnd5e's late delete of the concentration effect (and the buffs it held) is filed under the
  change that deleted that spell, read from the effect's own data, so "just this" on either
  change puts back the right things. An effect that names a spell no AI change deleted (the
  cached spell of a deleted wand, or a token whose effect names the base actor's item) still
  goes with the change on that actor.
- **No half undo after a history cap:** when the change history had to leave out an AI change's
  own records (its size cap, a day's cut, or the journal start), or the journal lost them, "just
  this" on that change is refused if it deleted an item or effect, because what dnd5e ended with
  it (concentration, a Bless on another character) would not come back. Other such changes are
  still undone, with a note that what Foundry and dnd5e did with them does not come back.
- **A stream of changes is no longer one endless action:** a browser starts a new change group
  after 30 seconds or 2000 operations even without a pause, so a module or macro that updates a
  document several times a second can no longer hide every later change from that browser once
  a cap drops its group. A guarded AI write is never split from what dnd5e does right after it,
  however long the apply runs.
- **A concentration effect cast from a wand, or named by the base actor's uuid, stays with its
  own change** when a later AI change in the same burst deletes another item on that actor: the
  effect is matched by item id, and a wand's cached spell by the wand it was cast from.
- **No partial action at the history's start:** an action with a record within a few seconds
  after the journal start (retention removed the day before, or Foundry's buffer wrapped) may
  have lost its first records, so it is left out whole and the history says it is complete only
  after it.

### Module

- **The creature index sees pack changes again and rebuilds them in the background** (#283
  lows 1, 3, 4): the index listened to `createDocument`, `updateDocument`, `deleteDocument`,
  `createCompendium` and `deleteCompendium`, hooks Foundry 14 does not have, so a changed Actor
  pack never invalidated it. It now listens to `updateCompendium`. The old invalidation sent a
  `DELETE` for the saved index, which Foundry's server ignores, so a creature change now writes
  its time to a hidden world setting (`creatureIndexDirtyAt`) from every GM browser, and a saved
  index built before that time counts as stale in every browser. Five seconds after the last
  change the bridge GM's browser (with Bridge User "Any GM": the active GM's) builds the index
  again. Creature queries no longer wait for that build: they get the saved index until the new
  one is ready, and only a world with no usable saved index waits. The warm-up at `ready` still
  runs in every GM browser with "Any GM". Still not seen: an edit to a feature or spell inside a
  compendium creature (Foundry fires no `updateCompendium` for it); a later pack change or
  "Rebuild Creature Index" in the Enhanced Index window picks it up. Tests cover the warm-up gates, the
  hook, the stale stamp, stale reads and the background rebuild.
- **Creature queries during an index build (#283 review low 2):** while the Enhanced Creature
  Index builds (the first load after a module update, or after a compendium change; longer than
  the bridge's 10 s on the Pi), list-creatures-by-criteria answers after 8 s that the index is
  building and to try again in a minute, instead of timing out. The build carries on.
  search-compendium with creature filters falls back to its name search meanwhile.
- **The creature index build no longer freezes the GM's browser** (#302 follow-up): a build
  loaded each monster pack with one call, which built every creature at once and froze the bridge
  GM's browser for about 10 seconds per big pack, so a creature query in that time could time out.
  It now loads the creatures in small chunks and lets the browser work in between, and skips pack
  entries that are no creatures. The chunk size adapts to the PC: each chunk aims for a quarter
  second, so a busy PC loads fewer creatures per chunk. Each pack starts with 5 creatures, since
  the first 2024 monsters take far longer to load than the 2014 ones. The progress note shows how
  far a big pack got. A Foundry tab in the background (hidden or minimized) loads in big chunks
  without pausing, since nobody is using it and a background tab runs the pauses far later.
  Also from the #302 review: a query on a world with no saved index can no longer get an empty
  answer when the build ends while it reads the file; a file read that began before a build ended
  no longer replaces the newer index (which cost one extra build); a current index in memory is
  served without reading the file again; and after a failed first build, creature queries use the
  basic search for 60 seconds instead of starting (and failing) a full build each time. The
  warm-up at `ready` and the rebuild after a pack change still build.
- **Creature index: fewer and safer background builds** (#293 delta review 2 lows): after a
  failed build, creature queries serve the saved index and start no new build for 60 seconds, so
  a build that keeps failing (an upload denied, a full disk) no longer runs and shows its error on
  every query. While a build runs, queries serve the index already in memory instead of reading
  and parsing the file again. The `creatureIndexDirtyAt` stamp now only goes up, and a build saves
  the stamp it saw instead of its own start time, so clock differences between GM PCs neither hide
  a creature change nor cause extra builds. The warm-up builds once more when the build it waited
  for turned stale meanwhile. The rebuild 5 seconds after a change is skipped when a build since
  the change (started by a creature query) already has it, so one edit costs one build, not two
  (seen live: two 14-second builds back to back). A new test runs the whole loop (edit, stamp,
  old index served, real rebuild, new index) with no stubbed build.
- **The creature index rebuilds when the world loads, not on the first query:** when the bridge GM's
  world loads and the saved creature index is missing or out of date (a module update changed its
  version, or the monster packs changed), the module rebuilds it in the background with its usual
  progress notes. The first creature search no longer runs into the 10 second query limit on a big
  world (18.8 s measured with seven monster packs). A search during the rebuild waits for that same
  rebuild instead of starting a second one, and so does the "Rebuild Creature Index" button.
- **Enhanced Creature Index window on ApplicationV2 (D-109):** Game Settings, Foundry AI Tool,
  **Configure Enhanced Index** now opens an ApplicationV2 window instead of the v1 FormApplication
  that Foundry 14 deprecates. Same switches and Rebuild button; Save keeps the window open and says
  "settings saved".
- **Compendium search asks for item summary fields only where a name matched:** the first
  search no longer re-indexes every Item pack one by one before matching (on a large licensed
  world it could pass the 10 second query timeout). Names match against each pack's plain index
  first (packs without an index load six at a time); then only the Item packs with a hit get the
  summary fields, all at once, within a 4 second budget: past it the search returns plain results
  and the next search has the summaries. Searches running at once share one fields request per
  pack. A pack whose fields request fails keeps its plain results instead of dropping out, a
  pack that fails to index no longer stops the others, and Foundry's own index check replaces the
  module's cache, so a pack re-indexed by something else gets its fields back. Packs written by
  dnd5e 6 send their `rarities` list too.
- **get-compendium-item keeps an activity's save:** the sanitizer dropped every `save` key, so
  save activities lost their ability and DC. Only an ability entry's legacy `save` is skipped now.
- **get-character-entity:** the item's HTML description goes out once (as `description`, no longer
  also in `system.description.value`), and a name shared by several items on the character is an
  error that lists their ids instead of a silent pick of the first.
- **GM windows, review lows (#403):** a failed redraw of a GM window is logged instead of becoming an
  unhandled rejection; the Combat window's Next/Previous turn buttons re-check the GM-only switch at
  every click; tests now cover hook removal on close and the escaped party text.
- **The Veil on the join page (I-086):** a GM-only "Join page look" button in the module settings
  gives Foundry's join page, the first screen players see, the campaign look: an original mist and
  castle background picture and a lamplit line in The Veil colours at the top of the world
  description (the GM can write the line). Foundry loads no module code or styles on that page
  and cleans the description when it saves it, so the button saves world details instead (the
  same request Edit World uses, no admin password): the background picture and one marked block
  with inline styles only. The GM's description text is kept; "Back to Foundry's look" removes the
  block and The Veil picture. The full stylesheet (fonts, panels, a lamplit Join button) waits for
  I-150.
- **Creature index chunk minimum stays at 5 (#306 low 1):** a minimum of 2 or 3 was measured on the 2024 monsters and did not shorten the longest freeze but made the build about 15% slower, so the comment next to the constant now records the numbers.
- **Scene snapshots in the play log:** `scene` records carry `data.active` (the active scene, or
  a GM preview), `data.players` (the players online) and `data.tokens`: the tokens on that scene,
  folded by world actor (uuid, name, PC or NPC, hidden only when all its tokens are), at most 200
  with visible actors kept first. `user-join` and `user-leave` records carry `data.isGM`; a
  player's `user-join` adds `data.activeSceneId` and the active scene's `data.tokens`. Rolls and
  item use carry `data.whisper` and `data.blind` when set; HP, condition, death save and combat
  turn records carry `data.hidden` when made through a token hidden from players. A GM client
  without a canvas records the active scene (with the players online) at load. Older records lack
  these and still read fine (their sessions list nothing).
- **Scene records name the right scene:** a `scene` record made when the GM activates a scene
  now carries that scene's id; it used to carry the id of the scene the canvas still showed.
- **Place the party on a scaled map:** the `place` action of `plan-party-change` sizes the tokens it creates like `fit-scale` (creature footprint in feet over the scene grid distance), so a party placed on a 40 ft town map is not house-sized. A 5 ft scene is unchanged and Undo still removes exactly the placed tokens.
- **Help button in the module settings (D-108):** Game Settings, Foundry AI Tool, **Open the GM
  guide** opens the GM guides on the wiki in a new browser tab. GM only.
- **`get-modules` is smaller:** manifest urls are only included with `includeManifest: true` (the version tracker asks for them), and a `#fragment` is dropped from them.

### Test kit

- **The kit waits for the creature index:** before it picks monsters, the kit waits (with no time
  limit) for the module's creature index to be current, using the new `ensureCreatureIndex` GM
  action, and logs how long a rebuild took.
- **`dashboard-controls`: the fold-party row passes:** `dash.during.fold-party` failed in the 2026-10-12 full
  run because the layout rows before it leave the During screen on Simple, which has no Party card. The row
  now picks Cards first. Live on test server A: 105 passed, 0 failed, 75 skipped.
- **`foundry-controls` sweep lows (#328 review) closed:** `foundry.changes.filter` now runs after the
  window's own Undo and Redo and also picks the GM from the Show list (only that person's rows, none of the
  AI's), and `foundry.tarokka.open-doc` is a row of its own after the first reveal was undone (it does a
  second reveal and undoes it) instead of a row nested inside `foundry.tarokka.reveal`, so a console error is
  no longer counted for both rows.
- **#279 review lows:** the wait after a new item re-reads the actor's species on every check, so
  a species replaced mid-wait must link too; `createHero` says plainly when gm.mjs did not send
  its `settleCreated` helper instead of failing on `undefined`.
- **The dashboard control sweep checks the combat strip:** `dashboard-controls` starts a combat
  with the kit's legendary monster and a hero (Combat buttons on for the run, both put back
  afterwards), so Boss prompts, the reaction ticks, selecting a combatant and the selection's
  Damage, Condition and Clear buttons are clicked instead of skipped, and must pass.
- **A "Claude" GM in every kit world:** `kit init` also creates a passwordless `Claude` Gamemaster
  in each kit world (kept as test data), so a session can join the kit worlds in the browser pane
  without taking the kit's own `Kit GM`. Init turns off Actor Studio's usage tracking for every kit
  user from the GM page, `Kit Player` included. The foundry-test-env skill lists the kit worlds and
  their users.
- **The combat strip sweep reads Combat buttons from the server:** `dashboard-controls` read the
  setting from the page's label, which says "off" until the dashboard's prefs event lands, so an
  already-on setting could be turned off afterwards. It now reads `/api/state`, waits until the
  page shows Combat buttons on before clicking a combatant, and reports a failed put-back (Combat
  buttons off, ending the boss combat) instead of ignoring it.
- **A species twin is never picked blind:** when the species list has no heading for the pack, or
  the item is a world item with no pack, and two entries show the same label (a 2014 and a 2024
  entry), `choosePick` used to take the first one; it now fails with a clear reason instead. A lone
  label is still taken. A full label ("Elf, High") that is on the list but cannot be placed now
  fails at once instead of falling through to the short label ("Elf").
- **`dashboard-controls` fails clearly on an old dashboard:** a dashboard whose `/api/state` has
  no `prefs` stops the scenario with a message to start it from the same checkout, instead of
  reading the page's label (the fallback #244 left behind).
- **`kit init` provisions only the PC's test Foundry:** `provisionWorld` refuses anything but
  `http://127.0.0.1:30001` on Windows, because its passwordless Kit GM and Claude would be an open
  GM login on a host others can reach. A loopback address is not enough on its own (the Pi's own
  `127.0.0.1:30000` is what its tunnel serves, an SSH forward makes the Pi look local). A remote
  target (the Pi) needs a way to give its GMs passwords first; there is no opt-out. TEST-KIT.md
  also says that an existing lower-role `Claude` is promoted to Gamemaster but keeps any password
  it has.
- **Level-1 character check (G0):** the `player-character-creation` scenario now also checks a
  new character's ability scores (the background's +3 on what the player entered, nothing above
  20), its saving throws (exactly the class's), the skills, tools, weapons, armor and languages the
  class, species and background grant, that no free choice was skipped, and the proficiency bonus.
  The expected values come from the picked items' own Trait advancements, so no book text is
  stored. A wizard without a Spellbook item is reported as a note.
- **The kit checks that the boss pips follow Foundry:** the dashboard control sweep spends a legendary action on the boss in Foundry (the boss's own legendary activity, used the way the table uses it), waits for the Legendary pips on the dashboard to drop by one, puts the pool back and waits for the pips to return. New GM actions `spendLegendary` and `restoreLegendary`; the fake combat state now reports a monster's boss resources too.
- **Tarokka offer dialog covered by the `foundry-controls` sweep:** `module.tarokka.offer-confirm` and
  `module.tarokka.offer-decline` now run instead of being skipped. The sweep lets the GM client see an
  active `tarokka-reading` module with a `secret` setting for the length of the two rows (the real module
  is used when the world has it and has nothing dealt), deals a new reading, and checks that Yes offers it and No says nothing.
- **Sweep review lows (#328) closed:** the player feature-switches row skips when the settings window was
  never read, `playerSettings` always closes its window, an announced console error is excused only inside
  its own row's time window, a skipped row hands its errors to the last step, the handout and Tarokka
  undo choose the new change against the Changes window's own row ids, the roll-card and open-document
  checks compare against what was there before the click, a reveal journal left behind by undo fails the
  Tarokka cleanup, and the row runner and dialog helpers have unit tests.
- **Console errors grouped:** the kit report groups the GM page's console errors by message and place
  (ids and line numbers stripped) with a count, first and last time and the scenarios, marks the known
  ones (Actor Studio's selector error and its 404) and warns about new ones at the top of the report and
  at the end of the run. The raw list stays in `report.json`.
- **The notification error explained and fixed:** the hundreds of `Cannot set properties of null
(setting 'hidden')` page errors in full runs came from chat cards the kit creates and deletes within
  100 ms while Foundry animates them as pop-ups. The kit's GM page no longer shows chat pop-ups, also after the page reloads (confirmed in a live full run: 0 of them, where one run without the reload step logged 8440).
- **A player makes a level-1 character (session 0):** the new scenario `player-character-creation`
  joins the kit world as the kit player in its own browser and builds a level-1 character per class
  in Actor Studio, the way players will at session 0: abilities, species, background, class, the
  advancement questions, the starting equipment and the spells. The GM side then checks the sheet:
  the player owns it, one level of the class, species and background, level-1 hit points, every
  planned item on the sheet, every spell the class gave on its spell list (species and feat spells
  may be off it), no console errors on the player page. It grants the Player role "Create New Actors" (Actor Studio needs it) and turns on Actor
  Studio's starting equipment for the run, and puts both back. Smoke builds a fighter and a wizard,
  full every 2024 class.
- **Actor Studio's Equipment tab driven by the kit:** the gold choices, the equipment choices, the
  item pickers ("any gaming set") and Confirm. Profiles may name `packs.equipment` (the srd profile
  uses `dnd5e.equipment24`); Actor Studio reads its item pickers from that list.
- **`t.joinFoundry(user)`:** a scenario can join the kit world as another user in a separate
  headless Edge; the runner closes it after the scenario.
- **The write flows' put-back reads the list again after each undo:** `dashboard-write-flows`
  undoes the newest change it made, then asks for the list again, up to 50 times. Before, it read
  the list once: when the Redo flow failed, the Just this undo stayed live and hid the older damage,
  so the hero ended with fewer hit points than it started with.
- **Actor Studio fork on the expected list:** the `heroes-studio` scenario ran live on both kit worlds
  against our fork of Actor Studio (2.10.5-aitool.1) and passes with no STUDIO difference and no console
  errors. For that build the expected list (`studio-expected.json`) leaves out the unset Subclass advancement,
  the jQuery selector error, the 404 and the "no slot to spend" feature problem; the slot finding now
  says that the fork fills level 1 slots only.
- **The expected list follows the installed Actor Studio:** `studio-expected.json` still holds the
  upstream 2.10.5 findings; the four the fork fixed carry `fixedIn: "2.10.5-aitool.1"` and are left
  out when the installed module is that build or a later build of the fork. The `heroes-studio`
  scenario and the console groups read the version from the GM page, so one run on upstream 2.10.5
  and one on the fork both pass with no new findings. An unknown version falls back to the upstream
  list and says so.
- **Actor Studio fork 2.10.5-aitool.2 (heroes levelled up in Studio end with full spell slots):** the
  `heroes-studio` scenario ran live on both kit worlds with that build and passes with no STUDIO
  difference, no console errors and no spell slot finding (`licensed` SYSTEM 23 to 13, `srd` 21 to 13).
  The slot entry in `studio-expected.json` carries `fixedIn: "2.10.5-aitool.2"`: still expected on
  upstream 2.10.5 and on aitool.1, a new finding on aitool.2 and later.
- **The undo window clicked for real:** `dashboard-write-flows` has three new flows on the Everyone
  tab of Recent Changes. Two damage changes on one hero: Undo on the older one asks to choose,
  Cancel and Escape change nothing, Just this gives back only its own hit points; Redo asks for
  the destructive tick, Escape and Cancel keep it undone, Confirm takes the hit points again;
  Everything since puts the hero back to before both. The put-back at the end leaves the kept undo
  alone. `dashboard-controls` names these flows for the controls it skips.

### Remote access (D-095)

- **The GM's Claude Desktop reaches the bridge on the Pi:** the Windows client installer has a
  Cloudflare tunnel option. It bundles a pinned `cloudflared`, keeps `cloudflared access tcp`
  running from a logon task (`installer/nsis/tunnel-client.ps1`) and stores the GM's service token
  per Windows user (DPAPI). The bridge's control port stays on loopback on the Pi; it is reached
  only through an Access application of its own.
- **Stage 12** now also checks that the control port answers on loopback and nothing listens beyond it.
- **Tunnel client, three small fixes:** a direct `tunnel-client.ps1 -Action Install` now stops the old
  tunnel before it writes the new `tunnel.json` (a changed host or port no longer leaves the old
  cloudflared running), waits up to about 3 seconds for the old listener to go before it refuses a
  port in use, and the `-NoTask` start quotes its arguments (a user folder with a space works).

### Developer tooling

- **The in-repo project dashboard is gone:** `scripts/dev/project-dashboard` and its npm scripts
  (`project-dashboard`, `project-dashboard:test`, `vault:sync`) are deleted, with its green and CI step.
  The Control Center (Gnuminator/control-center, port 3200) replaces it and runs the same suites in its own CI.
  The test kit's vault note now goes through `scripts/test-kit/lib/vault-push.mjs`, a copy of the Control
  Center's newer vault wrapper.

### Tooling

- **ffmpeg demo recorder raises the scene's window:** with `--recorder ffmpeg`, `Take.scene()` now
  brings the scene's browser window (found by its pinned title) in front of the others, since a
  screen recording shows whatever is on top and Playwright's `bringToFront` does not raise the OS
  window. Without it every recording showed only the last window opened.
- **Demo takes can record with ffmpeg:** `npm run demo:take -- <take> --recorder ffmpeg` records the
  top-left of the primary monitor with ddagrab and NVENC instead of going through OBS, which froze on
  window captures on 2026-10-18. OBS stays the default.
- **`drift:check` builds `shared` from the merged tree:** when the trial merge changes `shared/`, the throwaway
  worktree gets its own workspace links and builds its own `shared`, so a PR is no longer tested against the lane's
  older `shared/dist` (the case where a PR that added a `shared` export is merged under one that predates it).
- **`npm run green` ignores generated test reports:** the markdown lint now skips whatever `.gitignore` skips
  (`playwright-report/`, `test-results/`, `coverage/` and any new report folder), so a green after a failed e2e run
  passes without deleting files by hand.
- **Lane collision lines:** the planner and lane skills describe the Backlog keys `- touches:` and `- depends on:`, which the PM board reads to warn about two lanes on the same path or an item claimed before its dependency merged.
- **`lane:merge --wait-ci`:** `node <main copy of lane-merge.mjs> <PR> --wait-ci` waits in one
  process (up to 30 minutes) until every CI check on the PR's head commit has finished, then runs
  the normal gate unchanged and merges or refuses with the reason. A failed check ends the wait at
  once and is named (exit 3), a changed head refuses with "head moved" (exit 4), a timeout exits 5.
  The planner starts it with `run_in_background` once the review says Merge; lanes stop at "ready to
  merge" (D-122 log, 2026-10-16).

### Security (audit H1, L5)

- **Docker template publishes the Foundry link on loopback only:** `deploy/docker-compose.yml.template` maps `127.0.0.1:31415:31415` instead of `31415:31415`, so the unauthenticated link is no longer open on every host interface. Use the tailnet IP or an SSH tunnel to reach it on purpose. The container still listens on `0.0.0.0` inside (a loopback bind inside the container breaks the published port), now explained in the Dockerfile.
- **Pinned base images:** the Dockerfile uses `node:22.23.3-slim` and compose uses `cloudflared:2026.10.1`, both by digest.

### Developer tools

- **Drift check before "PR ready":** `npm run drift:check` fetches main, merges it into a copy of
  the branch in a throwaway git worktree, and runs there the guards that only fail once another
  lane's PR is on main (lint and em-dash baselines, changelog fragments, usage catalog, version
  sync, docs lint and links, the mcp-server tests with the tool counts, reference and set budgets,
  the module write gate). The lane's own tree is never touched; nothing is committed or pushed. It
  needs a clean tree and names the files when main conflicts.

### Dashboard (D-092, I-107)

- **Three During layouts:** Cards (the default: Live Feed first, Recent Changes, Handouts and
  Party as folding cards at the side), Simple/Full (a short screen, or everything with one
  switch) and Auto (combat brings the turn order and Party forward). Picked with **Layout** on
  the During screen and kept per world on the server, so the choice follows the GM to any
  browser. Every layout adapts to the width: one column on a tablet or a narrow window, the feed
  folded on a phone.
- **Layout trial:** a "Pick your During layout" card on Before (and Advanced, "Try the During
  layouts") shows each layout on the real screen with a small guide in the corner and a sample
  fight for Auto. Never a blocker: skipping keeps Cards. A quiet hint by the switcher shows for
  the first three sessions until a layout is kept or the hint is dismissed.
- **Combat buttons behind Advanced:** Damage / Heal, Condition and Clear in the turn-order strip
  are off by default and switched on under Advanced, "Combat buttons" (dnd5e's chat cards apply
  damage in Foundry; a new GM learns that first). Kept per world.
- **Check states that read apart:** ok is a filled round badge, warn an outlined square, fail a
  filled square; in The Veil, ok is a muted sage green and warn the lamplight gold.

### Development

- **Edit guard for coding sessions:** a PreToolUse hook (`.claude/hooks/guard-shell-edits.mjs`) refuses shell commands that rewrite repo source files (`.ts .tsx .js .mjs .ps1 .sh .json .yml .md`) with `sed -i`, `perl -i`, a python or node `-c`/heredoc script, or a heredoc, `echo` or PowerShell `Set-Content` written onto them, and tells the session to use the Edit or Write tool. Read-only use, commit messages through `git commit -F - <<'EOF'`, and writes outside the repo (scratchpad, `%TEMP%`, the vault) pass. A PostToolUse check (`.claude/hooks/warn-control-bytes.mjs`) warns when an Edit, Write or shell command leaves a source file with more ASCII control bytes than before (a backspace where `\b` was meant). Both are covered by tests that `npm run green` runs.
- **Green flakes fixed at the cause:** `npm run green` on Windows now runs every step on the
  portable Node 22 when it was started under another Node. Node 24.15 on Windows crashed natively
  (exit code 0xC0000409, no message) in 20 to 40 percent of the co-GM dashboard socket test runs,
  which showed as vitest "Channel closed" and as a dead run; the same tests passed 60 of 60 runs
  on Node 22.22.2, with either vitest pool. The 50,000-character timing check of the
  remote-command guard takes the best of three runs instead of one wall-clock sample (the ARM64
  container suite delayed one run to 207 ms against a 200 ms bound), and the co-GM stream tests
  wait for the last event of the connect snapshot instead of a fixed 30 to 60 ms; the narrow-screen e2e layout test polls until the panels have settled (it failed once under ARM64 container load).
- **Lane handover at each milestone:** the `lane` skill asks a lane to keep its vault handover
  note current when green passes, the PR opens and a review says Merge, so a lane that reaches the
  context limit hands over at once instead of rebuilding its state.
- **Typed actor builder (lint zero step 3, actor-builder sweep):** `data-access/actor-builder.ts`
  (NPC creation, attack, aura, save, passive and attack-with-save features, spellcasting,
  compendium spell and feature imports, item and NPC activity use) takes and returns named,
  exported input and result types instead of `any`, and the data-access facade uses them. ESLint
  warnings drop from 4105 to 3603; the file has one left (a deliberate `||`). The dnd5e item
  literals are unchanged and nothing changes on the wire; the one runtime difference is that a
  failed `useItem` keeps the original error as `cause`.
- **Typed actor lookups and character reads (lint zero step 3, sweep 5):** the shared helpers that
  find an actor by id or name (`findActorByIdentifier`, `resolveTargetActor`, the scene token
  lookup) return `Actor` instead of `any`, so their callers drop their casts. `characters.ts`
  (character sheets, item and effect search, spell slots) and `shared.ts` read Foundry and dnd5e
  data through `unknown` and the sheet field helpers. ESLint warnings drop from 3351 to 3143; both
  files have none left. Lookups, search results and sheets keep the same shape.
- **Typed bridge queries (lint zero step 2):** `shared/src/bridge-queries.ts` names the request
  and reply of 18 bridge queries once, for the backend and the module: the guarded write queries,
  the change journal, play and usage records, the journal folder and show-to-players queries, the
  player pages, the export and Library indexes, the character sheet, `getCharacterEntity` and
  `ping`. The module registers those handlers with `bridgeHandlers.on()`, which checks each reply
  against the contract; `FoundryClient.query` returns the typed reply or the module's refusal
  (`{ success: false, error }`). The services share one `unwrapBridgeReply` instead of four local
  copies, and the pumps lose their casts. The queries the `src/tools/` tools send join after the
  G0 lanes merge. Nothing changes on the wire; old modules and bridges still talk to each other.
- **System detection after a refusal:** when the GM gate refused `getWorldInfo` (a client that
  is not the GM's), the bridge cached the world as "not dnd5e" until a restart. It now treats the
  refusal like a failed query and asks again on the next call.
- **Typed Foundry edges (lint zero step 1):** the module's Foundry declarations now type the
  documents it reads instead of `any`: tokens, notes, walls, lights, regions (with their v14
  shapes), playlists, roll tables, rolls and dice terms, the Token placeable, user targets and the
  tokens layer, checked against the Foundry 14.368 source. `actor.system` and `item.system` are
  typed for dnd5e 6 from the installed 6.0.5 data models (`src/systems/dnd5e/system-data.d.ts`),
  so the core declarations stay system-agnostic. Embedded document writes return documents,
  `game.settings.get` returns `unknown`, and `canvas.pan` is declared synchronous as it is in v14.
  No behaviour changes; the warning count drops a little now and much more as the sweeps type
  their locals with these declarations.
- **ESLint 10 with a flat config (D-109, lint zero lane):** `.eslintrc.json` is replaced by
  `eslint.config.mjs` on ESLint 10 and typescript-eslint 8 (the user picked 10 over the 9 in the
  brief). It lints the same files. typescript-eslint 8 is stricter on the same code, so five rules
  that were already errors (unbound-method, no-unnecessary-type-assertion, prefer-optional-chain,
  no-base-to-string, no-duplicate-type-constituents) found 247 new hits; they stay errors and the
  hits are fixed (autofix, then hand-checked optional chains, and explicit primitive checks where
  a value was stringified). In tests, `@vitest/eslint-plugin`'s `unbound-method` replaces the
  typescript-eslint one, since `expect(mock.method)` is not an unbound call. The other new
  findings (stricter nullish checks, return types, preserve-caught-error and a few more) are
  warnings the lint ratchet counts; the baseline goes from 5999 to 6464.
- **Deliberate follow-ups for the lint zero sweep:** `reportUnusedDisableDirectives` is off,
  `no-unused-vars` has `caughtErrors: 'none'`, and the dashboard's React code has only the two
  classic hook rules (rules-of-hooks, exhaustive-deps). Each is switched on once its hits are
  fixed.
- **Typed session events (lint zero step 3, session-events sweep):** the module's play recorder
  hooks (`session-events.ts`: chat, rolls, damage, combat turns, HP and resource changes, effects,
  scene and journal events) read Foundry documents through `unknown` and the `doc-read` helpers
  instead of `any`, and the play-by-play has named types. ESLint warnings drop from 4105 to 3853;
  the file has none left. Recorded events keep the same shape and the same recording conditions.
- **Lint zero, sweep 1 (D-109):** return types and template strings in the module and the server;
  `require-await` is off and `||` stays allowed on strings, numbers and booleans (the lane's call
  after the user left both to it, 2026-10-08); informational module logs go through `log.ts`. No
  behaviour changes. Lint warnings 6464 to 5825.
- **Typed data-access reads (lint zero step 3, first sweep):** the module's scene and token,
  world, journal, chat, ownership and module reads use the typed Foundry declarations from step 1
  instead of `any`, with local result types for their replies. ESLint warnings drop from 5543 to
  4966; these six files have none left. No behaviour changes beyond leaving out an empty `img` key
  on the active scene and `??` in place of `||` on a few object fallbacks.
- **Typed data-access writes (lint zero step 3, second sweep):** the module's combat, rest and
  roll, resources and effects, actor creation, player roll buttons, creature index, world items
  and scene sound files use the typed Foundry declarations instead of `any`, with local types for
  the dnd5e roll and rest methods and result types for their replies. ESLint warnings drop from
  4944 to 4114; these seven files have none left. No behaviour changes: a few `||` became `??`
  only where the value is an object or an array.
- **Bridge contract tidy-up (#262 review):** game system detection logs a GM-gate refusal (a
  non-GM client holds the bridge) at warn instead of error, since it asks again on every call.
- **Lint zero, step 9:** six small rule families are at zero: `preserve-caught-error` (rethrown
  errors keep their `cause`), `prefer-promise-reject-errors`, `only-throw-error`,
  `prefer-nullish-coalescing`, `no-constant-binary-expression` and `no-useless-assignment`. 66
  warnings across 38 files, no behaviour changes. Lint warnings 3121 to 3055.
- **One keep-green command and a merge gate (D-122 phase 2):** `npm run green` runs what CI's
  build-test job runs and prints one line (a test keeps it in step with `ci.yml`);
  `npm run lane:merge -- <PR>` merges only with every check green on the head commit, a review
  note for that commit (Opus for risky paths), a changelog fragment, a clean drift check and room
  in the merge train; a context hook prints one line at the 350k and 400k handover marks;
  `npm run usage:week` reports startup size, tokens per merged PR and cost per weekly percent
  against the D-122 targets.
- **Leaner session start (D-122 phase 1):** new project skills `lane`, `planner` and `pi-work`
  hold the development process that used to load with every session; the start hook prints the
  due items from the private to-do list in one line; `.worktreeinclude` copies the private
  `CLAUDE.md` into new worktrees.
- **The steward's leftovers are gone (D-122 phase 3):** the start hook no longer prints the
  "lanes over 200k context" line (each session's own context hook warns it instead); the old
  in-repo project dashboard drops the lanes table, `--lanes` and the steward's place in the lane
  cap; the `lane` skill's merge command is one `&&` chain that never runs an empty copy of the gate.
- **Dashboard header test on any checkout:** the static-headers test "matches a group by file
  identity" no longer fails where `player.html` has an NTFS file id over 2^53 (its made-up 8.3
  path is now resolved to the real file).
- **Usage report: cost per request, startup and break-even:** `python scripts/dev/usage-report.py`
  takes `--curve` (cost per request by context size and a least-squares fit), `--startup` (what a
  fresh session costs in its first hour), `--breakeven` (how many requests until a handover to a
  fresh session is cheaper, and what cache expiry cost), `--all`, and `--json FILE`. It counts each
  API response once, keeps main thread and subagents apart, and reads only token numbers and
  timestamps from the transcripts. The default report is unchanged.

### Play

- **Fit tokens to the map's scale:** `plan-token-change` has a new action `fit-scale`. On a scene
  whose squares are not 5 ft (town and overland maps are 16 to 200 ft), it sizes each creature
  token so it covers its real footprint (a medium creature is 5 ft, a large one 10 ft, from the
  actor's size), with a floor of 0.25 squares so tokens stay visible. It also locks the token's
  size so dnd5e's Autosize does not set it back. Name tokens, or leave them out for every creature
  on the scene. A 5 ft scene is left alone. Plan, confirm and Undo like any token change.

### Backups and installer (follow-ups to PR #165 and #168)

- **Stale-backup DM, long-broken records:** an unreadable or invalid record file starts its problem
  clock at the earlier of its modified time and now, so a file that has been broken for days alarms
  on time after a bot restart, and a modified time in the future cannot push the alarm out.
- **Stale-backup DM, how to fix an unreadable record:** the DM names the task to run once ("Foundry
  Pi restic copy" or "Foundry Pi snapshot pull"); a successful run writes the record again.
- **Stage 6:** `record-pull.sh` uses `mv -fT` for its atomic rename; an unreachable "not read"
  fallback in the reader is gone.
- **Windows client installer:** when it runs as another account than the signed-in user (for
  example "Run as administrator" with a different admin account), it warns that Claude Desktop will
  not see the new entries and says to run it again as the signed-in user. A warning only: the
  entries are still written.

### Pi (I-145)

- **Game-night watch:** `scripts/gamenight-watch.mjs` checks Foundry every minute from the PC and posts to
  a Discord channel once when Foundry does not answer or is slow, and once when it is back. Posting is opt-in
  (`--post`); the default is a log-only dry run. The Pi is not changed. See "Game-night watch" in
  docs/dev/PI-SETUP.md.

### Module (I-134)

- **Session window, review lows (#412):** an open Session window reads the state again every 15
  seconds, so a start or end made from Claude or the dashboard shows up and the window no longer
  offers a duplicate start; reopening it shows "Loading" instead of the old state; a failed Start or
  End is no longer hidden by a read that was already on its way. A start or end from the window now
  records which GM clicked in the marker line's note.
- **Two more GM windows, behind the same "GM windows" switch (off by default):** "Session" shows
  whether a play session is open and has Start and End buttons (the dashboard's session marker), and
  "Scene" shows the active scene's light, weather and what is playing. The Session window asks the
  bridge through two new module-request tools, `get-play-session` and `mark-play-session`; a mark
  from the window carries only the action (start or end) and a short note, and writes one line to the
  bridge's session log. Needs a bridge from this release to use the Session window.
- **GM windows, shipped off:** a new world setting "AI Tool: GM windows (Combat and Party)" (off by
  default) adds a Combat and a Party button to the GM-only "AI Tool" group in the scene controls.
  Combat shows the turn order, round, hit points, conditions and defeated or hidden marks, with
  Previous and Next turn (Foundry's own combat methods); Party shows each player character's hit
  points, AC, passive Perception, level, conditions and spell slots left. Both read Foundry's data
  on the GM's browser, call no bridge tool and write nothing of their own; players never get the
  buttons.

### Obsidian (I-105)

- **Adventure hub notes:** the mirror writes one note per adventure in
  `AI Tool/Foundry/Adventures/` (a top Foundry folder with journals and scenes). It links every
  note of the adventure and the book's Library note, so each adventure is its own cluster in the
  graph.
- **Graph colours:** the Obsidian plugin has an "Apply AI Tool graph colours" command and button.
  It gives each adventure a colour and the Library grey in the graph view, and keeps your own
  colour groups. Open graph views reload in place with the colours. The mirror itself
  never edits Obsidian's settings.

### Module (I-108 part 1)

- **"AI changes" window inside Foundry:** GMs get an **AI Tool** group in the left toolbar (scene
  controls) with an **AI changes** button. It opens the same list as the dashboard's Recent
  Changes (newest first, 20 and a Show more for 100, diff lines, **Undo** with a confirm), refreshes
  by itself when the AI makes or undoes a change, and works from the GM's own browser even though
  only the Assistant GM browser holds the bridge link: the request is relayed through Foundry's
  GM-only `user.query` to that browser.
- **New link frames `module-request` and `module-reply`** (additive, outside the core frame union):
  the browser that holds the link can ask the backend to run `list-recent-changes` or `undo-change`
  for a GM. The backend accepts them only from the active module socket, only for those tools, with
  at most 20 kB (UTF-8 bytes) of arguments, and runs them through the same dispatch table as the
  control channel. An undo from the window records the GM's name on its audit entry
  (`requestedBy`).
- **The window refreshes when the backend has recorded the change**, not after a timed guess: the
  backend calls the module query `aiChangesUpdated` after every recorded apply or undo.
- **Any GM mode:** a GM browser whose bridge link is not the active one (the bridge serves the
  newest) now asks the browser that holds the active link, and the search carries on past a browser
  that cannot answer.
- **Old bridge, new module:** the bridge sends a `bridge-hello` listing what it supports when a
  module connects; against an older bridge the window says "Update the AI Tool bridge to use this
  window." at once instead of waiting 30 seconds.

### Module (I-108 follow-ups)

- **Any-GM, two tabs of one GM:** the bridge now answers a window request from any open tab whose
  hello says it is a bridge user, not only the active one, so an older tab can no longer win the
  race with an instant "not connected". Tabs with no hello (an old module) or that are not bridge
  users are still refused.
- **"Update the bridge" for the new windows:** the bridge lists `module-request:<tool>` for every
  tool it answers, and the module checks the tool against it. A bridge from the first I-108 build
  (the plain `module-request` only) serves just the AI changes window; the Handouts and Tarokka
  windows say "Update the AI Tool bridge" instead of "Tool not allowed".
- **Who made a change:** a change made from a window in Foundry shows `by NAME` in the AI changes
  window and in the dashboard's Recent Changes, and `gm/audit-log.jsonl` keeps it as an optional
  `requestedBy` (still `v: 1`).
- **Handouts queue changes reach other windows:** queueing or removing a handout (from Claude, the
  dashboard or a window) now refreshes the Handouts windows other GMs have open.
- **Tarokka:** a window request can no longer plan a reveal for a position that is already revealed;
  change it from the dashboard or with Claude.
- **Old modules:** the module now says in its hello that it understands the change signal, and the
  bridge only sends it to a module that does, so an older module no longer logs one failed query
  per recorded change.

### Module (I-108 part 2)

- **"Handouts" window inside Foundry:** the **AI Tool** group in the scene controls gets a
  **Handouts** button (GMs only). The window lists the reveal queue (oldest first, with the scene
  and the players each page is for, and **Remove**), has one **Reveal next** button for the active
  scene with a **Show it now** tick that is unticked every time the window opens and
  after each reveal, and shows who has read which revealed page. Reveal asks you to confirm in a
  Foundry dialog that shows the plan's summary and diff, then applies it; cancel does nothing. The
  window refreshes when the backend records a change and has a Refresh button, and works from the
  GM's own browser through the same relay as the AI changes window.
- **Module requests can now plan and apply a handout reveal, and nothing else:** `MODULE_REQUEST_TOOLS`
  adds `list-revealed-pages`, `plan-page-reveal` and `apply-planned-change`, and the backend narrows
  them (`MODULE_PLANNERS` in `module-requests.ts`). A module request may run `plan-page-reveal` only
  with `reveal-next` or `unqueue`, and may apply only a plan that such a planner made through a
  module request (checked through the guarded-write service, feature included). Adding the Tarokka
  reveal later is one line. An apply from a window records the GM's name on its audit entry
  (`requestedBy`), like an undo does; relayed applies get the 120 second timeout.

### Module (I-108 part 3)

- **"Tarokka" window inside Foundry:** the **AI Tool** group in the scene controls gets a
  **Tarokka** button (GMs only). The window shows the current reading (source, when it was dealt or
  imported, how many are archived) and its five positions. Card names and ids and the GM's notes are
  hidden ("Card hidden") until the **Show cards** tick is on; the tick is unticked whenever the window
  opens or closes and survives a refresh. Each position has **Open Journal / Scene / Actor** buttons
  or "not linked", a "revealed" badge with **Open page**, or "hidden from players". **Reveal...** on an
  unrevealed position opens an inline form (the text the players read, 1 to 5000 characters; an
  optional title; a **Show it now** tick that is unticked every time the form opens). Reveal plans it,
  asks you to confirm in a Foundry dialog that shows the plan's summary and diff, then applies it;
  cancel does nothing. Linking cards and dealing or importing a reading stay in the dashboard or with
  Claude. The window refreshes when the backend records a change and has a Refresh button; typed
  text and ticks stay across those refreshes.
- **Module requests can now plan a Tarokka reveal and read the reading:** `MODULE_REQUEST_TOOLS`
  adds `get-tarokka-reading` and `plan-tarokka-reveal`, and `MODULE_PLANNERS` gets the one line
  `plan-tarokka-reveal` (feature `tarokka`). The apply rule is unchanged: only a plan a module
  planner made through a module request can be applied from a window, and only with `planId`,
  `confirm` and `confirmDestructive`. Linking and importing are still not reachable.
- **Handouts window: "Show it now" no longer unticks itself on a redraw.** A refresh or a change-log
  signal used to clear the tick while you were deciding. It is now kept while the window is open,
  and cleared after each reveal (confirmed, cancelled or failed) and when the window closes.

### Bridge (I-109 part 2)

- **A 7-day history of everyone's changes:** the bridge keeps what players, the GM and the AI changed in Foundry in the GM vault, and Claude can list it with the new `list-changes` tool (who, what and when, newest first; filter by person, thing and AI or human). Undo of players' and the GM's changes comes later. `FOUNDRY_AI_CHANGE_JOURNAL=off` turns the history off.

### Module (I-109)

- **Change journal:** the Foundry module now records every change to actors, items, tokens, scenes, combat, journals and map placeables (who made it, the values before and after) for the coming full undo. Nothing is visible yet.

### Module (I-109 part 4)

- **The "AI changes" window is now "Changes":** it lists everyone's changes (players, the GM and the AI) from the last week, with who made each one, a "Show: All / AI / each person" filter, and **Undo** on any change that can still be undone. The scene-control button is renamed too (its internal name is unchanged).
- **Undo asks the right question:** it plans the undo and shows what will be put back before you confirm. When a later change touched the same thing, the window lists those changes and offers **Just this**, **Everything since** or **Cancel**; under **Advanced** a **Rewind the whole table to here** asks twice (the full list and count, then a button that names the count) before it applies.
- **Redo:** a change that was undone shows "undone by NAME" and gets **Redo** when the undo can itself be taken back.
- **Older bridge:** without `list-changes` the window falls back to the AI-only list and the plain undo, with no filter or Redo.

### Bridge (I-109 part 4)

- **Module requests:** `list-changes` and `plan-undo-changes` join `MODULE_REQUEST_TOOLS`. `plan-undo-changes` is a module planner (feature `change-undo`, any scope, only `id`, `scope` and `rewindTable`), so a window can apply only an undo plan it made itself. The bridge hello lists the two new `module-request:<tool>` capabilities.
- **Undo plans say how many:** `plan-undo-changes` answers with a `count` of the changes the plan undoes.

### Undo for everything (I-109, PR 6)

- **Everyone's changes as daily notes in the GM vault:** when the Obsidian vault is set up, the
  backend writes one note per day, `AI Tool/Everyone/<date>.md`, with every change the players,
  the GM and the AI made in Foundry that day (who, when, the same readable lines as the
  dashboard's Everyone tab), shortly after each change. Read-only: undo stays in the dashboard
  and in Foundry's Changes window. A note edited in Obsidian is left alone; old days are kept.

### Undo for everything (I-109 follow-up lows)

- **Follow-ups stay with their change in a fast burst:** when two AI changes land within one
  burst and Foundry's or dnd5e's follow-up of the first (a combatant gone with its token, the
  dependents of an ended concentration) arrives after the second has started, the history now
  files it under the change that caused it, so "just this" on either change puts back the right
  things. When two AI changes touch one actor in a burst (a condition removed, then a
  concentration spell deleted), each keeps its own follow-ups, and a token deleted, put back and
  deleted again keeps each combatant with the delete that removed it. An AI change whose ops span two history actions keeps all its follow-ups, and
  "everything since" keeps a follow-up's newer value (a combat turn the GM moved afterwards)
  instead of writing the old one back. Undoing the redo of an item delete no longer says the
  ended concentration effect was "already gone" while putting it back.
- **Daily notes (`AI Tool/Everyone/`):** a change the history regroups under a new id on a
  partial day no longer shows twice beside its carried copy (two people who made the same change
  in the same minute stay two lines); a middle dot in a name or summary
  is written as its entity so the line reads back right; a player named "AI" is listed as
  "AI (player)".

### Undo for everything (I-109 follow-ups)

- **Journal files are kept 7 days and capped:** the backend removes `changes-<date>.jsonl` files
  older than the history span once a day, and the oldest ones while the files hold more than
  64 MB in all (`FOUNDRY_AI_CHANGE_JOURNAL_MAX_MB`; the Pi's vault is an SD card). It remembers
  from which day the history is complete: `list-changes` says when the cap removed days inside
  the span, and "Everything since" or a rewind to a change before that day is refused instead
  of silently skipping people's changes. A file that cannot be removed is retried later.
- **Foundry's own follow-ups stay with the AI change:** when the AI deletes a token in combat,
  the combatant Foundry removes (and the turn it moves) no longer show as the GM's own change.
- **The GM browser's journal buffer is capped at 32 MB** besides its 5000 records, and record
  sizes are measured in UTF-8 bytes.
- **Two updates to one document in the same server millisecond** are two records: an update's
  key carries a hash of its values after, so neither is dropped and both can be undone.
- **A GM edit within 300 ms of an AI write** (the bridge in their own browser) is listed and
  undoable as their own change when it touches other things; only the system's own follow-ups
  on the AI's things (Bloodied after an HP change) still belong to the AI change.
- **An undo made in the dashboard** is listed as the GM's ("GM (dashboard)"), not the AI's, and
  no longer falls under the AI filter.
- **Ownership lines name the user** ("ownership for Anna") when the history has seen that user,
  instead of the user id.
- **Redo wording:** "undone together with other changes" appears only when the undo really took
  back several changes (the backend now says how many), not for a one-change undo with two lines.
- **Changes window, filter:** when a full page holds only hidden rows, it says so and points to
  Show more instead of "No changes match this filter".

### Undo for everything (I-109 history lows)

- **dnd5e's dependent deletes stay with the AI change:** when the AI deletes an effect or an
  item (ending concentration), the effects on other actors, the templates, regions and summoned
  tokens dnd5e removes with it no longer show as the GM's own change. Undoing that change puts
  them back too (the plan says how many), and a redo takes them away again: the module deletes
  a dependent before the effect that names it, and in an undo a document dnd5e already removed
  counts as done instead of failing the whole plan (and a later undo of that undo leaves it
  alone, with a "Left alone" line, instead of re-creating it from nothing). What dnd5e changes on the AI's own target
  (Bloodied) is left to dnd5e. Fast consecutive AI changes that land in one burst are now one
  history action each, so a follow-up stays with the change that caused it. The live write
  sweep has the case (an AI-ended concentration, undone and redone).
- **Lost journal records move the history start:** when the GM browser's change buffer wraps
  before the bridge read it, the bridge remembers from when the records are complete again, and
  `list-changes` and a rewind say so (with the time of day) instead of skipping people's changes
  without a word. A GM browser reload while the bridge is down still leaves no trace; the file
  comment says so.

### Bridge (I-109 part 3)

- **Undo for everything:** Claude can now undo anyone's change with the new `plan-undo-changes` tool: just that one (what changed after it stays, amounts such as hit points, uses and currency are adjusted by that change's part), or everything since on the same thing, or a rewind of the whole table. Apply the plan with `apply-planned-change`. Undoing that change again is the redo, and an AI undo can be undone too. What is undone is worked out from the audit log, so a redo brings the original change back; a redo needs the original feature's switch on. A rewind that takes back a deleted token or actor brings it back as it was before, with its items and effects. The new switch "AI Tool: Undo for everything" is on by default.

### Handouts (I-110)

- **Show it now:** a page reveal or a Tarokka reveal can also pop the page up on the players'
  screens through Foundry's own Show Players. The tick **Show it now** sits next to **Reveal next**
  in the Handouts drawer and in the Tarokka **Reveal…** form, and `plan-page-reveal` and
  `plan-tarokka-reveal` take `showNow`. It is off every time unless ticked, it goes only to the
  players the page is revealed to (every player when it is for everyone), and hiding a page never
  shows it. Undo takes back the reveal but cannot close the popup, and the plan says so. If the
  popup fails the reveal still stands and the dashboard says so.

### Obsidian

- **PC stats only for real PCs (I-120, lane D):** the play recorder now notes whether a player
  owns a character (`playerOwned` on a record's actor), and the stats (the `AI Tool/Stats/PCs/`
  notes, the campaign stats note and `get-play-stats`) keep a character only when a player owns
  it. Spare, pregenerated and test-kit characters no longer get a stats note each (the test vault
  had 4,446 of them). Characters in records from before this change stay, since those records do
  not say.
- **Compendium actor links go to the world NPC:** in mirrored page text, a link to a compendium
  actor (any form: `@UUID[Compendium...]`, typeless, legacy `@Compendium[...]`, or one of its
  items) goes to the world NPC's note when a world NPC stands for it: the NPC made from it (its
  compendium, duplicate or core source), else the only world NPC with the compendium actor's
  name (case-insensitive). Ambiguous names keep the Library link. The module resolves this per
  opted-in journal (`actorLinks` in the export index, part of the journal's `sig`), so a world
  copy that appears or goes re-renders the page notes within one reconcile (10 minutes). An NPC
  imported with only `flags.core.sourceId` now shows what it was made from too. Every mirror
  note renders once more (renderer version 9).
- **Adventure hubs link the Campaign Home (I-120 b):** each adventure hub note starts with a link
  to its campaign's `Home.md`, so the graph joins every adventure to the campaign. A new Home has
  an **Adventures** section (a table of the hub notes). A Home that still holds the old template
  untouched is upgraded to the new one on the next export; an edited Home is left alone and
  listed in `AI Tool/_status.md`.
- **Library notes without a book (I-120 c):** a generated note `Library/Books/Without a book.md`
  links every Library note whose entry names no source book, grouped by kind folder, so those
  notes are no longer loose in the graph. It goes to the vault trash once every entry has a book.
- **Library link labels with brackets:** a name with `[` or `]` no longer shows a stray backslash
  in Library links (notes pick it up when they are next rewritten).
- **Who is here:** a scene mirror note in the GM vault lists the scene's tokens under "Who is
  here", each linked to its NPC or PC note and labelled with the token's name, with how many
  tokens share the line, their disposition and whether they are hidden. A `tokens` property counts
  them. The export index carries the tokens folded by actor (never their positions), so adding,
  removing, renaming or hiding a token reaches the note within one reconcile (10 minutes), while
  moving tokens changes nothing. The player vault never reads the export index or mirror notes (a
  test pins it). Every mirror note renders once more (renderer version 8).
- **Pasted Cloudflare header lines work:** Cloudflare's copy buttons copy the header name too
  (`CF-Access-Client-Id: ...`). The plugin now drops a leading `CF-Access-Client-Id:` or
  `CF-Access-Client-Secret:` and the spaces after it from the two service token secrets before it
  sends them.
- **Prep notes, lists at column 0:** a prep note property written as a YAML block list with its
  items at the start of the line (`fvtt_uuid:` then `- Actor.x`) is read like an indented list,
  both for matching `fvtt_uuid` and for the property lines in `get-prep-digest` (#159 review).
- **Plugin through Cloudflare Access (R1, D-094):** the Obsidian plugin can reach a dashboard
  behind Cloudflare Access, such as the one on the Pi. It sends a service token's Client ID and
  Client Secret (`CF-Access-Client-Id`, `CF-Access-Client-Secret`) from Obsidian's secret storage,
  to https addresses only, and the dashboard's GM token for the GM role, so the dashboard needs no
  change. An answer that is not the dashboard's own (Access's login or refusal page) now says to
  check the Access token instead of "HTTP 200". New GM guide `docs/gm/obsidian.md`: what is in
  the vault, where prep goes, and connecting the plugin.
- **Prep note follow-ups (#162 review):** of two session plans for the same game night, the one
  written last is the one Claude reads; the plugin says a new plan's date is today and to change
  it for another game night (also in the template hint and the GM doc); an empty frontmatter
  block before a `---` rule in the body is read right; names like `aux.notes` are made safe on
  Windows.
- **Prep that connects (R2, D-094):** the export writes four prep templates into
  `Prep/Templates/` (NPC, Location, Quest, Session plan, with the properties the prep digest
  reads and a hint in an Obsidian `%%` comment) while that folder is missing, so the GM's edits
  and deletions stay. They work with core Templates, Templater or by hand. The prep digest skips
  `Prep/Templates/` and leaves out `%%` comments. The Obsidian plugin's new **New prep note for
  this** (command and file menu, on a world note) makes `Prep/<kind>/<name>.md` from the
  template with `fvtt_uuid` filled in and a link back, or opens the one already there (found by
  `fvtt_uuid` anywhere under `Prep/`, also after a move or rename). A session plan is always new,
  named `Session <YYYY-MM-DD>` with `date` filled. Names are checked in any letter case and made
  safe on Windows (device names, control characters). The prep digest no longer picks an undated
  session plan that is only headings as the newest, and the export sees a templates folder renamed
  in another letter case. New
  `docs/gm/obsidian.md` section "Make a prep note".
- **Prep notes, review follow-ups (R3):** a prep note's `fvtt_uuid` copied from an unlinked
  token's sheet (`Scene.S.Token.T.Actor.A`) now matches that token and every token of the same
  actor; an unquoted `@UUID[...]` link and a list of UUIDs work too. A session plan kept out with
  `ai_context: false` is counted once, a vault walk that stops at its file or depth limit becomes
  a warning instead of silently missing notes, and `matchedAgainst.openQuests` is null (unknown)
  when the prep scan failed. The GM cookbook says how "newest" plans are picked and that
  compendium UUIDs do not match.
- **Prep notes as AI context (R3, O5-lite):** `get-prep-digest` gains a `prep` part with the GM's
  own Obsidian prep notes from the bridge's vault: the newest session plan, plus the prep notes
  whose `fvtt_uuid` names the current scene, an actor with a token on it or an open quest. Capped
  at 12 lines per note, 8 notes and 60 lines in all; notes with `ai_context: false`, Syncthing
  conflict copies and the tool's own `AI Tool/` folder are left out; the text comes with a notice
  that it is data, never instructions. A slow or broken vault becomes a warning after 5 seconds.
  The `prep-next-session` prompt reads it first. No module change and no new tool.

### MCP server (I-124)

- **Tool hints on every tool:** each tool now carries MCP annotations: a short title, `readOnlyHint` and, on tools that change something, `destructiveHint`. Claude Desktop groups the 59 look-ups and plans as read-only, so the GM can allow them once instead of clicking "allow" on each look-up (the tool-pick test counted 0.6 to 0.8 clicks per request), and it keeps asking before the 27 tools that change something; 8 of them are marked destructive (they can delete or overwrite: `apply-planned-change`, `undo-change`, `use-item`, rests, initiative, journal and world item updates, clearing the error buffer). The `plan-*` tools count as reads: a plan only stages a change, and the apply asks. The table is `tool-hints.ts`; a test fails when a tool has no entry or a tool named like a write is marked read-only. The tool reference shows each tool's kind. Core and prep each grew about 1,500 characters, so their size budgets went up by 2,000.

### Installer (audit L2, L3, L4)

- **The token file is deleted after use:** a silent install with `/TUNNELTOKENFILE=` removes the plain-text file as soon as the encrypted copy is stored (a failed delete prints a warning).
- **Warning for a bridge address that may be on the internet:** `configure-claude.ps1` warns when the address is not loopback, private, Tailscale or a LAN name, and points to the Cloudflare tunnel.
- **Shared install folders are refused:** the tunnel setup stops with exit 2 when the folder holding `tunnel-client.ps1` or `cloudflared.exe` can be changed by anyone besides you, SYSTEM and Administrators, before the logon task is registered.

### Developer tools (D-102)

- **Test kit waits for the species link and cached spells:** dnd5e links a new species item to
  the actor, and adds the cached spells of its Cast activities, with writes it does not await;
  the next advancement manager writes its copy of the actor back whole. The kit started the
  background within about 100 ms of the species, so on a slow run 8 species in `origins-species`
  lost their walking speed and darkvision, and Air Genasi its Shocking Grasp (reported as
  SYSTEM). `createHero` now waits for both after each step and fails the build (as SYSTEM) if
  they never arrive. A player clicking through the forms is far slower than that. The wait lives
  in its own file with unit tests, and resolves spells with the async `fromUuid` so a spell in a
  pack whose index is not loaded is not skipped.
- **Test kit picks the species it plans:** the Actor Studio drop-downs carry no uuid, so the kit
  picked "Elf, High" by its shortened label "Elf" and every elf became a Drow (every gnome the first
  gnome) without a failure. Species, background, class and subclass are now picked from the uuid:
  by the full label when the list shows it (Actor Studio 2.10.5-aitool.4 does), else by the entry's
  position among the pack's entries that shorten the same way, and a count mismatch fails the pick.
  The log line says which group heading matched, or that none did and the whole list was searched.
  `player-character-creation` also fails a character whose species, class or background item does
  not come from the picked uuid (a 2014 and a 2024 Fighter share an identifier), and notes any
  feature or spell name that sits on the sheet twice, with each copy's type and what granted it
  (gear and the copies dnd5e keeps for a Cast activity, such as Favored Enemy's free Hunter's Mark,
  are left out).
- **Start alerts hook:** a project SessionStart hook (`.claude/hooks/start-alerts.mjs`) that
  prints nothing when all is fine and otherwise up to nine short lines: `CLAUDE.md` differs from
  the vault master, who holds the test server lock, lanes at 200k context or more, and a missed or
  paused session-notes run (the last two from the control center).
- **Kit run command:** `npm run kit:run` takes the test server lock, builds, restarts the test
  environment on the kit world, runs the test kit, stops the environment, releases the lock and
  records the result in `<kit home>/last-run.json` and the vault note `Test kit runs.md`. On
  demand, or overnight with `--nightly` (`scripts/test-kit/register-nightly.ps1` registers the
  scheduled task, hidden, no catch-up run in the day). Ctrl+C or a closed console stops the
  current step and still releases the lock; the nightly run takes over a stale kit run lock.

### Process

- **Lane skill:** a lane puts a `Backlog: <id>` line in its PR body, so the live PM board shows the open PR on the lane card.
- **`npm run usage:week` shows the split per model:** a Models line after the targets gives turns
  per model (main thread + subagents) and each model's share of the weighted cost, so a week
  where lanes slip back to Opus shows up (`models` in `--json`).
- **Model routing rules in the lane and planner skills:** every Agent call, Workflow `agent()` call
  and `start_session` (cards and successors too) sets `model`, because an unset model inherits
  the caller's; the Opus review is picked from the PR's file list. Finding: vault D-122.
- **`usage:week` no longer has a startup share target:** the 20% target needed an average turn of
  about 385k with a 77k start, which the 350k/400k hand-over rule forbids (D-122 log, first
  weekly check). The Share column stays as information; the Targets line has four figures. The
  Models test now asserts the exact line, the sort order, an `other` family and a response outside
  the window, and `priceOf` says Mythos is weighted 3.
- **Haiku steps named in the lane and planner skills:** reading long vault notes, CI and test
  logs and summarising review notes go to a Haiku 5.5 subagent with `model` set. Also: a delta
  round on lows is Sonnet for non-risky PRs only, and the weekly check says "more turns than Opus"
  in a window after 2026-10-12.
- **Planner skill:** "Backlog upkeep" now covers the live PM board's lines (`- id:`, `- board:`, `- pi: yes`, `W21` / `item:<id>` blockers), keeping the `Board.md` go / no-go lights true, and triaging the "Captured on the board (triage)" chapter that the board's Capture and Promote fill (D-124).

### Test tools (I-016)

- **`live:sweep` now runs every write tool:** besides the direct-write tools it plans, applies, checks, undoes and checks again the party (pace, rest request, place, add to combat), Tarokka (import, links, reveal, and checks that the reading from before comes back), handout (queue, unqueue, reveal, hide), Obsidian mirror and planned-undo tools, plays and stops a playlist, and runs `use-item` without a click (the clean-up closes its dialog). It turns the party, Tarokka, handout and Obsidian mirror switches on for the run and puts them back. The three `request-*` tools still need the Player user logged in and are skipped with the reason otherwise.
- **Test world helper (test worlds only):** three new modes behind `/api/test/live-sweep` (`switches`, `fixture`, `playlist-state`) and a clean-up that also removes sweep playlists and closes `use-item` dialogs.
- **A failed sweep step no longer leaves guarded changes behind:** if a step fails between an apply and its undo, the clean-up undoes what is left (newest first), unqueues a handout it queued, and checks that the Tarokka reading, its archive and its reveal journal are as before the run. The Tarokka link undo still leaves an empty `{}` per card in `gm/tarokka-config.json` (harmless; Backlog).

### Dev tooling

- **`lane:merge` refuses a review note whose Head line is out of order (#314 L3):** each `## Verdict` needs a `Head reviewed:` line between it and the previous verdict (or the top of the note), and none may follow the last verdict. Before, a verdict written above its own Head line tied to the previous round's sha, so a "Do not merge" could be cleared by a separate Merge note for the new head. The same hole is closed for a sha inside the verdict heading, a Head line with no `## Verdict` (for example a `###` heading), a `Head reviewed:` mentioned in prose (only a line that starts with it counts), two shas before one verdict, and a verdict under a short sha of the PR head. The gate names the note as malformed and says what to fix.
- **`lane:merge` merge-train lock: a stale lock is taken over by rename (#314 L4):** two runs that both saw the same stale lock could both get in, because the second deleted the first run's fresh lock. The lock is now renamed to a name only that run uses (one rename wins, the others retry), and a live lock caught by mistake is put back. A test replays the race (it fails on the old code).
- **Model guard hook:** `.claude/hooks/guard-model.mjs` (a PreToolUse hook on `Agent`, `Task` and `start_session`) refuses a call with no `model`, because an unset model inherits the caller's and an Opus session then starts Opus workers and lanes. `start_session` takes a full model id and refuses a short name such as `sonnet`. Forks, cloud starts, starting an already proposed card and the title-only offer card are exempt. Tests run in CI and `npm run green`.
- **Merge lock and review-note lows:** `lane:merge` now reports a failed link back when it takes over a stale lock (a stderr warning when another run took the slot, the lock moved back where hard links are missing), waits and times out on a persistent takeover error instead of spinning, and a run releases only the lock it wrote (a token in the lock file). The shell-edit guard no longer treats `p = Path(p)` in a loop as a reuse of the loop variable. Doc and test touch-ups for the review-note format and the re-fetch order.
- **`usage:week` target labels read `TARGETS` (#315 round 2 L1):** the text after each figure in the targets line (`<=75k`, `<=18`, `~15`, `~14`) is built from `TARGETS`, so changing a target changes the line. A new test puts every figure exactly on its target (all `ok`) and checks the labels follow a changed `TARGETS`.
- **`lane:merge --wait-ci` lows:** a test now covers the real re-fetch case (`fetched: true`, as every real run has): exactly one `git fetch aitool main`, after the wait. The `gate()` test helper takes `fetched`. Two skill lines in the lane and planner skills are wrapped at 100 characters again.

### Test kit (D-090 lane 2)

- **Module sync on save (D-102):** `sync-module.ps1 -Watch -Session <id>` runs the module's
  TypeScript build in watch mode and copies the module to the test server after every build
  change, only while that session holds the test server lock. Without the lock it says who holds
  it and copies the waiting change once the session holds it; it never takes the lock itself.
- **Test server scripts:** a damaged `pids.started.json` (empty, broken, a list, an entry without
  a pid or a start time) no longer stops `start.ps1` and `stop.ps1`; the bad entries are skipped
  and the service is judged by its port and command line alone (a #192 review low).
- **Failed dashboard requests say which tool and why:** a dashboard API request that answers 400
  or more is recorded as `HTTP <status> <method> <path> <tool>: <error>` (the tool's name and the
  server's error text, never its arguments) instead of the browser's bare "Failed to load
  resource" line, so a failed control row in the report names the tool that refused.
- **Pre-flight findings on a big world:** the `dash.preflight.show-findings` row waits for the
  drawer's own run to end before it opens the findings list (on the licensed world the run ended
  after the click and drew the list again, closed).
- **Dashboard pages in a real browser (slice 4 plumbing):** test kit scenarios can open dashboard and
  player pages in Edge (`t.browser`, also in a separate browser with no login) and attach screenshots
  to the report (`t.attachFile`). Console errors of those pages show in the report with the page they
  came from and are never merged with Foundry errors.
- **Dashboard write flows and the login split in a real browser (slice 4):** two new test kit
  scenarios click the dashboard's write flows (confirm window, Undo, Tarokka, party, handouts, notes,
  player links) and check the login split with random tokens in a fresh browser; the dashboard is
  restarted for the split and put back in the normal mode afterwards.
- **Dashboard control sweep and rendered player check in a real browser (slice 4):** a new test kit
  scenario opens or checks every dashboard and player control of the usage catalog in Edge (a table
  classifies each one; a unit test keeps it complete) and attaches a result row per control and one
  screenshot per drawer, view and During layout; a second scenario checks that the drawn `/player`
  page names no hidden token, canary or true monster name.
- **The write flows switch their own features on (slice 4):** `dashboard-write-flows` turns the
  Tarokka, handouts and party features on for the run and puts them back afterwards, and makes a kit
  party group when the world has none, so no flow is skipped for a switch or a missing group. The page
  the login split opens with no token keeps its expected 401 errors out of the report, and the player
  checks delete their canary token by id.
- **Safer test dashboard restart (slice 4 review):** `scripts/test-env/stop.ps1` stops a recorded pid
  only when it owns that service's port (a stale pid that another process has by now is refused with
  exit code 1 and forgotten); the kit refuses to restart the dashboard from a checkout with no built
  dashboard and leaves a split it did not make alone. A write flow that is refused for a switch the run
  turned on itself now fails instead of skipping; the login split reads the player page once it has
  drawn and checks that the no-token page logs nothing but 401 and failed-resource errors; the control
  sweep fails a row on a console error even when the row was skipped, and the Pick button and the
  player name picker are required rows.
- **The control sweep covers the Everyone tab and the undo window (slice 4 delta review):** the
  I-109 controls (the AI and Everyone tabs, the person filter, the Everyone rows' Undo, Redo and
  lines, and the undo window's Cancel, Just this, Everything since, Advanced, the rewind questions,
  the destructive tick and Escape) are classified; the sweep turns GM Actions on for the run and
  walks the undo window read-only (Apply and Redo stay with the guarded undo checks). `start.ps1`
  records each service's start time in `pids.started.json`, and `stop.ps1` decides from facts
  (`Resolve-StopAction`, table-tested): it stops our node process by its port or its command line
  (not on its port yet), the `cmd.exe` wrapper with our command line and its node child, reports a
  pid another process holds (another start time or command line) as not running, refuses a
  stranger on our port, keeps the pid when it cannot tell, and `reset-demo-world.ps1` stops on a
  refusal instead of copying over an open world. The control sweep sets GM Actions on instead of
  toggling the button.
- **The test kit engine, first slice:** `npm run kit -- all` builds the SRD test world
  `ai-tool-kit-srd` from the dnd5e compendiums (12 level 1 heroes, 11 monsters chosen by rule from
  a CR and type matrix, a walled combat map) and runs five scenarios against the bridge, the module
  and the dashboard: bridge health and catalog, compendium monsters, guarded damage with undo, a
  scripted fight checked against the play log and stats, and the player page spoiler check. Each
  run writes a report as Markdown, JSON and HTML. The kit only writes to its own world and refuses
  the live bridge ports. Licensed scenarios and run reports stay on the PC, never in a repo.
  Details: `docs/dev/TEST-KIT.md`.
- **CI:** the kit's engine tests, a check that every scenario names only real tools, and a full
  build and run against a built-in fake dashboard (no Foundry needed).
- **Every feature on every hero, plus deep checks (slice 2b):** two new scenarios. `heroes-features-use`
  uses every activity of every hero feature that can run without a dialog and checks that it posted a
  chat card, consumed the uses it says it consumes and raised no error; the hero is put back after
  each use. `heroes-features-deep` runs 21 rule checks against class tables of the 2024 SRD (Rage
  damage and resistances, Wild Shape, Channel Divinity, Sneak Attack dice, Bardic Inspiration die,
  Focus and Sorcery points, Pact Magic slots, Action Surge, Lay on Hands, Second Wind, Arcane
  Recovery, Divine Smite, Cunning Action, Extra Attack, superiority dice, Unarmored Defense,
  spell slots, Hit Dice, short and long rest recovery, proficiency bonus). Failures carry the KIT,
  CONTENT or SYSTEM class. Two new GM actions, `inspectFeatures` and `exerciseActor`, have fake
  twins, so `kit all --fake` runs both scenarios in CI.
- **Heroes get the ability scores of their class:** the standard array is placed for the class (15 in
  its primary ability, Constitution 13), so a Bard or a Sorcerer no longer has Charisma 8 and no
  uses of its Charisma features. Actor Studio heroes get the same scores.
- **Known findings per profile:** `heroes-advancement`, `heroes-features-use`, `heroes-multiclass`
  and the origins scenarios count the CONTENT and SYSTEM problems on the profile's known list instead
  of failing on them, and a new problem still fails. An entry must name the problem it covers
  (`what`, with the count where one problem packs several items) and may cap its matches per run
  (`max`); a hero that did not build is never known. The licensed list stays on this PC; the srd list
  in the repo has one entry (the dnd5e 6.0.5 Monk Self-Restoration grant). The report has a "Known
  findings" section.
- **Fewer false failures in the feature checks:** a use that only recovers each turn (Sneak Attack)
  is not expected to spend outside combat, as in dnd5e; a grant named by a short `Item.<id>` uuid is
  looked up in its own pack (a 2024 subclass grants its Unarmed Strike that way); and a CONTENT note
  names the pack the item came from, so a known-list entry can cover one pack's import gaps.
- **Pick coverage (slice 2a):** every pick records what the system offered, and the report's "Picks"
  section lists per class and choice the options no hero picked.
- **Coverage heroes:** at sizes `full` and `long` the kit builds extra heroes (role `coverage`, "Kit
  Fighter 3 cov 1") for play-changing options no hero picked (fighting styles, maneuvers, invocations,
  damage resistances), up to `--coverage-cap` (default 40); `--no-coverage` turns it off.
- **Every class and subclass, leveled and checked (slice 2a):** the kit builds heroes through
  dnd5e's own advancement with no dialogs, from a content profile (`--profile srd` in the repo; a
  licensed profile only on this PC). Smoke: every class at 5. Full: every class at 1, 5, 11 and 17
  plus every subclass at 20, 2024 and remaining legacy versions. Choices rotate through the options
  so the matrix picks each one. The new `heroes-advancement` scenario compares every hero with its
  class and subclass data (granted features, scale values, HP, spell slots, skills, saves) and
  classes each failure as KIT, CONTENT or SYSTEM. One hero belongs to Kit Player, so the player
  page check now covers the player character HP rules. Reports show coverage and build console
  errors.
- **Known findings on the licensed profile:** a profile names the profiles whose known lists count
  for it too (`"knownAlso": ["srd"]` in the licensed profile, because it includes the system's own
  packs), its own entries first; `spells-cast-all` reads the known list like the other scenarios;
  a monster finding ends with the monster's pack and a spell finding with the spell's pack, so an
  entry's `match` can name the pack and the same creature in two packs is told apart.
- **Licensed kit monsters from the imported Monster Manual:** a profile can name the pack its
  build's monster matrix picks from, and one rules version (`"matrixMonsters": {"pack": ...,
"rules": "2024"}`). The local licensed profile uses it, so its kit monsters no longer come from the
  system's SRD copies, whose features name the ids of a Monster Manual module that is not
  installed (31 unresolved links in the licensed world).
- **`strahd-kit` is a kit world:** a throwaway copy of the campaign world (the same name as the
  Pi's test copy), so the Curse of Strahd scenarios (on this PC only) can run against the adventure.
  The campaign world itself is still refused.
- **Known findings in the monster scenarios:** `monsters-matrix`, `monsters-every` and
  `monsters-odd` count the CONTENT and SYSTEM problems on the profile's known list (like the
  heroes and origins scenarios) instead of failing on them, and name the entries in the step
  detail and a `known` attachment; a new problem still fails. A challenge rating 0 creature with
  no items, or whose items carry no activity at all (a mount, a familiar, a summoned servant), is
  no longer a "no items" or "no action to use" problem, and a creature with no type at all no
  longer makes the bridge "disagree" with Foundry. The srd list gains the dnd5e 6.0.5 SRD findings
  of the full run (the Werewolf's and the Unseen Servant's creature type, the Avatar of Death's
  multiattack, the Cloaker's spellcasting ability, the Cloud Giant's Misty Step uses).
- **Every monster, checked (slice 3a):** three new scenarios cover the monster compendium of the
  content profile. `monsters-every` copies each monster into the kit world, uses one action, checks
  the copy against its compendium entry and against what the bridge tool `get-character` says, and
  deletes the copy again. `monsters-matrix` counts the monsters by challenge rating band, creature
  type, size and trait (resistances, immunities, senses, languages, spells, legendary actions,
  lair, movement) and lists the gaps. `monsters-odd` checks the odd mechanics: legendary actions
  (does using one spend the pool the dashboard's Boss pips read?), legendary resistance, lair,
  regeneration, shapechangers, movement modes, recharge rolls, multiattack and spellcasting. Every
  failure is classed KIT, CONTENT or SYSTEM. The `smoke` size samples a few dozen monsters, `full`
  does all of them. Details: `docs/dev/TEST-KIT.md`.
- **Test kit internals:** the GM actions `listMonsters`, `createMonster` and `deleteMonsters`, a
  `recharge` operation and a `changed` list for `exerciseActor`, the scenario context now has
  `t.size`, and the fake compendium has the odd creatures the new scenarios need. The `srd` profile
  lists the legacy `dnd5e.monsters` pack too.
- **Species, backgrounds, feats and multiclass heroes, checked (slice 3c):** four new scenarios.
  `origins-species` applies every species of the content profile to a level 1 hero through the
  system's own advancement and checks size, speed and movement modes, senses, trait grants and
  choices, granted features and their uses against the species' own data. `origins-backgrounds` does
  the same for backgrounds (ability score increases under the 2024 rules, skill and tool
  proficiencies, the origin feat and its grants). `origins-feats` adds every feat, one at a time, to a
  copy of a host hero that meets its prerequisites (origin, general, fighting style and epic boon
  feats); a feat no host can take is listed with the prerequisite that failed. `heroes-multiclass`
  builds twelve multiclass heroes by leveling into a second (and third) class: the 13 in the primary
  ability the kit sets, the reduced proficiencies a further class gives, the combined spell slot table
  with Pact Magic kept apart, hit points, hit dice and the features of every class. Every failure is
  KIT, CONTENT or SYSTEM; known and accepted ones go in `data/origins-expected.json`. `smoke` takes a
  sample, `full` does everything the profile has. Details: `docs/dev/TEST-KIT.md`.
- **Test kit internals:** the GM actions `listOrigins`, `describeOrigin` and `cloneHero`; `createHero`
  can now add items (a feat, a second class at its level) to an existing kit hero, take its own ability
  scores and answer a Size choice; `describeClass` can describe a class as a second class. The fake has
  matching species, backgrounds, feats and multiclass rules, with quirks the tests switch on.
- **Test kit slice 3c, first live run:** the four scenarios pass on the `srd` kit world and have no KIT finding on the licensed one. The run fixed how the kit reads dnd5e 6 species speeds and senses, skips advancements of a higher level than the hero, and allows the proficiencies a chosen feature or the class's subclass adds to a second class. Results and what is left: `docs/dev/TEST-KIT.md`.
- **"Picked items missing" carries its count:** the `heroes-advancement` problem now says how many
  chosen items are missing (`3 picked item(s) missing`), like the missing grants, so a known-list
  entry for one item cannot cover a new one beside it; a list longer than six ends with "...".
- **Every spell cast once, plus 31 deep spell checks (slice 3b):** two new scenarios. `spells-cast-all`
  gives every spell of the profile's spell packs to a suitable caster hero and casts it once at its
  base level with no dialog, no measured template and no summons; each cast is judged (no error, a chat
  card, the slot taken, none for a cantrip, concentration begun) and the hero is put back after it.
  `smoke` casts a repeatable sample of about thirty spells, `full` casts them all. `spells-deep` runs
  31 rule checks on SRD spells: spell attack bonus, save DC, save for half damage, a save that negates
  with a condition, area templates (sphere, cone, line, cube, wall), concentration (begin, replace,
  none), upcasting (dice, targets, healing), healing and temporary hit points, teleport, a reaction
  (Shield), armor and bonus effects, rituals, cantrip damage by character level, Pact Magic, which
  slot is taken, a refused cast, a summon (placed and cleaned up) and a spell scroll. Failures carry the
  KIT, CONTENT or SYSTEM class. Two new GM actions, `listSpells` and `exerciseSpell`, have fake twins,
  so `kit all --fake` runs both scenarios in CI. Scenarios can read `t.size`.
- **Heroes built in Actor Studio (slice 2c):** a new scenario, `heroes-studio`, builds one hero per
  class through the Actor Studio module's own windows (Playwright clicks: the ability scores, species,
  background and class pickers, "Create Character", the level-up window for each level, the Spells tab)
  and compares it with the raw kit hero of the same class, level and choices: class levels, subclass,
  hit points, armor class, ability scores, proficiencies, items and features granted, spell slots,
  scale values, where each item came from and what each advancement holds. A difference is a finding
  of kind KIT, CONTENT, SYSTEM or the new STUDIO (Actor Studio itself). The feature use pass of slice
  2b runs on both heroes, and Actor Studio's own console errors are reported as findings. Four new GM
  actions (`inspectBuild`, `studioPump`, `adoptActor`, `deleteKitActor`) have fake twins; against the
  fake the scenario builds the "Studio" hero with the builder, so `kit all --fake` tests the comparison
  in CI. The `srd` profile now lists `foundryvtt-actor-studio` under `modules` (run `kit init` once).
  A scenario can name console errors it reports itself (`knownConsoleErrors`) and a scenario gets the
  GM page as `t.page` (null against the fake).
  Known findings are listed in `data/studio-expected.json`: they are counted and the scenario passes,
  a new one fails. `kit init` turns off Actor Studio's usage tracking (it posts to its author's server
  by default) and a run never turns it back on.

### Scene mood and music (follow-up to PR #406)

- **One track at a time:** `play` or `switch` on a sequential or shuffle playlist that is already on
  a later track keeps that track instead of starting the first one as a second track.
- **Refused while planning:** soundboard-mode playlists (they cannot play as a whole) and weather
  ids Foundry does not know (the reply lists the valid ones).
- **Undo note:** the `plan-scene-mood` text now says music undo is refused once a playlist has moved
  on to its next track by itself.

### Scene mood and music (I-034, I-129; ships off)

- **`plan-scene-mood` and `list-scene-moods` (play set):** Claude can set a scene's darkness, global
  light, weather and playlist, save a named mood preset on the scene ("Crypt", "Tavern at night"),
  apply it later, and start, stop or switch a playlist ("play the tavern music"). Every change is
  a guarded plan with the usual confirmation, Undo and an entry in Recent Changes, so music can be
  undone too. Off by default: the module setting "AI Tool: Scene mood and music (writes)" must be
  on. `list-scene-moods` shows the presets, the scene's look and the playlists.
- **Module:** new read-only bridge queries `planSceneMood` and `getSceneMoods` and the feature
  switch `scene-mood`. The Play tool set grows to 32 tools and its size budget to 32,000
  characters.

### NPC turn assistant (I-125; ships off)

- **`plan-npc-turn` (play set):** Claude reads the running fight and proposes a monster's turn. Without
  a move it returns the NPC whose turn it is (speed, attacks) and each enemy's distance, AC and hit
  points. With a grid square it checks the move (inside the speed, square free) and plans it as one
  guarded change with the usual confirmation, Undo and an entry in Recent Changes; with an attack and
  a target it also checks the reach after the move. The attack roll stays with `use-npc-activity` and
  the damage with `plan-actor-change` (the result names both), since a roll cannot be undone. One move
  and one attack per call; multiattack, spells and legendary actions come later. Off by default: the
  module setting "AI Tool: NPC turn assistant (writes)" must be on. Distances count whole squares;
  walls and difficult terrain are not checked.
- **Module:** new read-only bridge query `planNpcTurn` and the feature switch `npc-turn`.
- **Tool budget:** the play set's size budget goes from 32,000 to 33,000 characters for this tool.

### Obsidian (O7)

- **Player vaults:** with `FOUNDRY_AI_PLAYER_VAULTS_DIR` set, the co-GM dashboard keeps one
  Obsidian vault per player, holding only what that player may see: the handouts revealed to them
  (recaps in `Recaps/`), their own character, the public session log, and the world's theme. A
  folder is updated in place, file by file, only when something changed, so a Syncthing share of
  it keeps working; every session of the log is kept. Off by default; sharing the folders with the
  players comes later with the Orange Pi setup.

### Obsidian (I-120 follow-ups)

- **An edited Home is a standing note, not a problem:** `AI Tool/_status.md` lists it under "Your
  own notes (kept as you edited them)" instead of "Skipped", it no longer counts as a skipped note,
  and the automatic render no longer warns about it on every export.
- **"Without a book" waits for a complete Library refresh:** an incomplete refresh no longer
  rewrites the note from the rows seen so far, so the list does not shrink until the next run.
- **Spare characters stay out of the party totals:** characters no player owns were already left
  out of the per-PC stats; now they are also left out of the session and campaign party numbers
  (damage taken and dealt, healing, PC downs, the highest roll). A spare character's down still
  shows in its fight. Table counts (all rolls, spells cast) are unchanged.

### Obsidian (I-121)

- **Scene and journal notes link their prep note:** a scene mirror note links its location prep
  note and a journal note its quest prep note (a `prep` property and a "Related notes" Prep link),
  as NPC notes already did, so the link goes both ways. A prep note the GM adds, moves or removes
  later reaches the scene, journal or NPC note at the next vault scan (within 10 minutes), without
  a change in Foundry. Every mirror note renders once more (renderer version 7).

### Obsidian (R4)

- **Seen in, two edge cases:** an NPC no longer counts as seen when the GM changes its HP or
  conditions while it has no token on the active scene (Strahd's sheet edited while he waits in
  the castle), or through its token on a scene the GM only previews. A combat turn now goes by
  the combatant itself: hidden in the combat tracker, its token hidden, or its token on another
  scene. PCs still count without a token (their players see their sheets).
- **Seen in:** NPC and scene notes list the play sessions where they appeared, newest first, each
  linking its session note, and carry a `last_seen` date property. It is built from Foundry ids in
  the play log, never from names, and only while a player is connected: an NPC counts when it
  acted at the table (a roll, item use or chat that was not whispered or blind, damage or healing,
  a condition, a combat turn) or had a visible token on the active scene. GM prep, creating,
  placing or moving tokens, and scenes the GM only previews never count. PCs get no list (their
  stats note covers it). The
  export writes the index to the bridge vault (`gm/obsidian-seen.json`) and the mirror re-renders
  only the notes whose list changed.

### Fixes (Part C lows, round 3)

- **Remote access guide:** step 5 now says "Save the route." right after the route is described, and
  the optional JWT paragraph says "save the route again".
- **Obsidian plugin:** two Cloudflare Access header lines pasted into one field with no newline
  between them are split, so the Id and Secret each get their own value.
- **Windows tunnel installer:** when registering the sign-in task fails under `-NoStart`, the error
  no longer claims the old tunnel was stopped (it was left alone).

### Remote access (Part C)

- **Tunnel installer:** a failing task registration in `tunnel-client.ps1` Install now ends with a plain
  error line that says the old tunnel was stopped and to run Install again; a `-StateDir` that ends in a
  backslash is trimmed so the quoted task and `-NoTask` arguments work.
- **Obsidian plugin:** the Cloudflare Access Id and Secret fields accept both pasted header lines in one
  field, and a Secret line pasted into the Id field sends no Id instead of a wrong one.
- **Docs:** `set-dashboard-access.sh` no longer says stage 5 must be run again; Remote access step 5 says
  to save the route again.

### Pi backups (PB-06)

- **Discord DM when the PC's backup copies go stale:** after each successful run, `pull-restic.ps1`
  and `pull-snapshot.ps1` run one fixed command on the Pi (`record-pull.sh restic|snapshot`, installed
  by stage 6), which writes the Pi's own clock into `/var/lib/foundry-backup-pulls/<kind>.json`
  (root-owned, outside the foundry user's tree; the bot only reads it). The recorder bot reads those files every 15 minutes and DMs the owner when either kind (restic or
  snapshot) is older than 3 days, judged per kind (`FOUNDRY_AI_BACKUP_STALE_DAYS` changes it): one DM
  naming the stale kind or kinds and their age, a reminder at most once a day for each stale kind, one
  "copied again" DM for a kind that recovers while the other keeps its own schedule. A record that
  stays missing (while the other kind is recorded), unreadable or invalid for longer than the limit
  counts as stale too, and a record dated more than a day ahead is invalid; no DM while nothing was
  ever recorded. The first check after a bot start waits 15 minutes, so a restart does not repeat the
  DM. A Pi that cannot be told only logs a WARNING on the PC. Rollout: stage 6, a new tool build (stage 5), stage 8;
  the scheduled tasks need no re-registering. Details: `docs/dev/PI-SETUP.md`, "Stale backup copies".

### Installer (PB-09)

- **The Windows installer is now a Claude Desktop client installer:** it installs only a portable
  Node.js and the bundled MCP client, and no longer ships or installs the Foundry module or a local
  bridge (no Foundry data-folder detection, no module section). Foundry, the bridge and the module
  run on the home server.
- **It asks for the bridge address** (a host name or IP, for example the server's name on your
  private network; port 31414 by default) on its own page, validates it (not empty, no spaces or
  quotes) and remembers it for the next run. Silent install: `/S /HOST=<name or IP> [/PORT=31414]`.
- **The five Claude Desktop entries** (`foundry-mcp`, `-play`, `-prep`, `-build`, `-admin`) are
  written with `MCP_CONTROL_HOST`, `MCP_CONTROL_PORT` and `MCP_NO_SPAWN=1`. Every other entry and
  key is kept, a timestamped backup is made first, and a damaged config file is left alone instead of
  being recreated. Both the classic `%APPDATA%\Claude` file and the Microsoft Store build's copy
  (`%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude`) are written; the classic one is
  created when none exists.
- **Claude Desktop must be closed** (it rewrites its settings when it quits): the installer asks you
  to quit it from the tray icon and retry, waits up to two minutes in a silent install (exit code 3
  if it is still open) and never closes it. Uninstall removes only the five entries.
- The settings file is read and written as UTF-8 without a BOM (Windows PowerShell 5.1 would
  otherwise garble every non-ASCII character), replaced atomically, and only the newest five
  timestamped backups are kept. The classic `%APPDATA%\Claude` file is created only when no
  Microsoft Store Claude Desktop was found. Process detection fails closed and ignores Claude Code.
  The address is a host name, IPv4 address or bracketed IPv6 literal.
- `configure-claude.ps1` takes `-BridgeHost`, `-BridgePort`, `-Uninstall` and `-ConfigPath` (one file,
  for tests). The batch fallback wrapper, the local `start-server.bat` and `test-connection.bat`
  are gone. The installer ships `node.exe` only (not npm or a second copy of node.exe) and uses LZMA
  compression, so it is much smaller.
- Fixed: the version stamp for the Programs list wrote doubled backslashes into the registry key
  path.

### Removed

- **WebRTC connection path (PB-09):** the Foundry module and the bridge now talk over one
  WebSocket (31415) only. The `werift` dependency, the WebRTC signaling port (31416, test 31516),
  the chunk reassembly code and the `FOUNDRY_CONNECTION_TYPE`, `FOUNDRY_STUN_SERVERS` and
  `FOUNDRY_WEBRTC_PORT` settings are gone, which clears the two audit findings tied to `werift`.
  The module setting "Connection Type" is no longer registered; a value still stored in a world
  is ignored and the module always uses the WebSocket. The setting is unregistered rather than kept
  hidden (as PB-03 did for retired settings) because Foundry ignores stored values of unregistered
  module settings; checked live with a stale "webrtc" value. Nothing used WebRTC (Foundry runs on the
  Pi and is reached over Tailscale). Docs, the compose and Docker files and the test-environment
  scripts no longer mention it.

### Orange Pi (#310 L1)

- **Stage 5 builds a tag whose build is pruned of its dev packages** (from `pi-build-2026-10-12`, the merge of PR #319,
  on). Older refs such as `v0.21.0` still work with `TOOL_REF` and keep their dev packages. `rebuild-drill.ps1` uses
  the same default (see the release-tags entry for how the default is chosen).

### Test kit (I-028)

- **The kit can run against the Pi (tools only):** `kit run --target pi --not-game-night` runs the
  scenarios that only call bridge tools against the Orange Pi's throwaway world `strahd-kit`, to
  find out which tools need a canvas that the Pi's no-screen GM browser does not have. It is opt-in
  and never the default, refuses any other command than `run`, any other world, `--fake`, this PC as
  the host and the live bridge ports, and stops unless the Pi's Foundry is launching `strahd-kit`. A guard in front of the dashboard
  client lets a scenario call only the tools it declared, and only read or `plan-*` tools, and
  re-checks the world before each call.
  Host and ports come from a targets file outside the repo (no secret in it). The new scenario
  `canvas-tools-headless` calls ten read or plan tools and logs, per tool, whether it worked or
  failed for want of a canvas; it also runs in a normal local run as the baseline.
- **`fetch-kit-login.ps1`:** copies the kit session's `Kit GM` password to a file on this PC with one
  read-only command, without printing it; `-Remove` deletes it.

### Pi scripts and test kit (pi-lows-2)

- **Kit session teardown cutoff:** `kit-session.sh` now stores `STAMP_EPOCH` (seconds) next to `STAMP` and passes it as `SINCE_EPOCH`, so a daylight-saving change or a timezone change on the Pi cannot move the cutoff for which actors `MODE=down` deletes. An older state file without it falls back to `STAMP`.
- **Stage 15 confirm:** `CONFIRM=1` refuses while the safety revert service is running, instead of saying there is nothing to cancel.
- **Stage 11 asset folders:** refuses a link to a folder anywhere below `ddb-images` or `tokenizer`, not only the top folder.
- **Kit player run:** `player-run.mjs` reads `/api/status` and refuses the live world (or a server with no world) before it opens a browser. A repo folder named `..out` now counts as inside the repo, and the `--out` refusal test no longer depends on the working directory.

### Orange Pi

- **Stage scripts no longer write in the foundry user's folders as root:** `lib.sh` has one helper
  that edits a JSON file as the foundry user (temp file plus rename, mode kept, the foundry user as owner) and one
  that copies a file the same way. Stage 5's check world, stage 11 (`set_world`, the kit world's
  `world.json`), stage 12 (the saved copy of `options.json`, putting it back, the proxy options),
  stage 13 and the kit session use them, so a link left at a temp name or at an asset name is never
  written through. Stage 11's asset merge uses `cp --remove-destination`. Stage 12's backup copy of
  `options.json` is now owned by the foundry user. The temp name is `options.json.foundry-tmp` for
  all of them. The change reaches the Pi on the next run of each stage.
- **Stage 5 checks the new build before it stops anything:** after the prune it loads one module of
  the bridge, the dashboard (including its server-only AI client) and the shared package from the build, so a runtime package the prune
  took away stops the stage with the failing package named, while the services and the old copy
  are untouched.
- **Stage scripts no longer disturb a game night (deep review r37 S1 to S5):** `lib.sh`'s `enable_unit`
  restarts a running service only when its unit file or a listed settings file changed in that run (or with
  `RESTART_UNITS=1`); a rerun that changed nothing leaves Foundry, the bridge, the dashboard, the Assistant GM
  and the tunnel running. Any stage that stops or restarts a service first refuses while players are online
  (Foundry's `/api/status`, the Assistant GM browser counted as one) or a Discord recording runs, and every
  stage refuses without a `dietpi-backup` snapshot that completed today; `FORCE=1` in front of `bash` overrides
  the first two, `NO_SNAPSHOT=1` the snapshot check (for a brand-new Pi). A restart a guard refused still
  happens on the next run, because a file newer than the running service counts as changed.
  Stages 5 and 12 warn when the dashboard player/GM split is off.
- **Safer installs:** stage 2 pins Node (`NODE_VERSION`, default v24.21.0) instead of following
  `latest-v24.x`; stages 2 and 3 unpack next to the old folder and swap, instead of `rm -rf dir/*` first.
- **Backups and sync:** stage 8 adds the recordings folder to dietpi-backup's exclude list (D-126 q26);
  the Syncthing ignore list on the Pi (stage 7) and on the PC (`setup-syncthing-pc.ps1`) adds
  `.obsidian/plugins` and `.obsidian/community-plugins.json` (D-126 q28). All of it reaches the Pi on the
  next run of each stage.

### Orange Pi (#310 and #311 follow-ups)

- **A dev-only import can no longer reach the Pi unnoticed:** `scripts/pi/runtime-imports.test.mjs`
  (a CI step, also in `npm run green`) reads the sources of the bridge, the dashboard server, the Discord
  bot and `shared` with the TypeScript parser and fails when one imports a package that is not a
  `dependencies` entry of its workspace, because stage 5 drops the dev packages. It also checks the
  Pi's browser scripts and that the lock keeps a single copy of `playwright-core`.
- **Stage 5 prunes on a rerun too:** a build of the same ref that still has its dev packages (an
  earlier stage 5, or a ref that moved past the prune) is built once more, pruned; a pruned build
  carries `.tool-pruned` and is left alone. The empty `node_modules/@storybook` folder is removed.
- **Stages 11 and 13 end with the GM password check:** they warn when Foundry has no administrator
  password or a world has a Gamemaster or Assistant GM without one, so a world or GM user added
  after stage 12 is noticed (add `lib-gm-passwords.sh` to the pipe; the stage says so when it is
  missing). The administrator password is under the Configure gear (Application Configuration) and
  reads "Change Password" once set; the docs and messages now say so.
- **Stage 13 container test:** a second run on the same fake Pi (the module install is skipped) and the
  closing GM password check are covered.

### Pi scripts (lows batch)

- **Stage 15 (SSH keys only):** the CONFIRM step checks the live daemon and the drop-in again before it stops the safety timer; a `Match` line written `Keyword=value` is read correctly; a failed reload or a dead sshd rolls back or restarts it and leaves the timer armed when ssh is not active again; the port lookup reads all of `sshd -T` (no SIGPIPE).
- **Stage 5 (tool):** the load check also loads the Discord bot's voice code, fails when the build leaves more than the console handles open, and says "timed out after N seconds" when it times out.
- **Stage 9 (ssh log):** the timer check uses `systemctl is-active --quiet`.
- **Stage 11 (world):** refuses, before anything stops, when `ddb-images` or `tokenizer` in the world data is a link.
- **Kit session:** `MODE=down` deletes only the actors `Kit Player` owns that were made after `up`; older owned actors are kept and listed. The kit refuses nothing new for a normal session, since the actors it makes are all newer.
- **Test kit:** `scripts/test-kit/player-run.mjs` is the player run (a Player builds a level 1 character with the standard array, the kit's sheet checks judge it); output goes to `--out` or a temp folder.
- **Tests:** more container scenarios for stages 11 and 15, and tests for `5-check-world`.

### Orange Pi (D-123)

- **Stage 15, SSH with keys only** (`scripts/pi/remote/15-ssh-keys-only.sh`): before the Cloudflare
  tunnel goes live, the Pi's SSH server stops taking passwords. A drop-in,
  `/etc/ssh/sshd_config.d/00-foundry-keys-only.conf`, sets `PasswordAuthentication no`,
  `KbdInteractiveAuthentication no` and `PermitRootLogin prohibit-password`; the main `sshd_config`
  is not edited. The stage refuses unless root has a valid key that sshd really accepts, the main
  config includes the drop-in folder, ssh is not socket-activated and no `Match` block sets a login
  value; it checks `sshd -t` after writing and `sshd -T` for root from three addresses after that
  (an earlier line that overrides a value rolls the drop-in back and lists the lines that win). Like
  stage 9 it then arms a 5-minute safety timer (it puts the old settings back and starts ssh if it
  is down) unless a new key-only connection confirms (`CONFIRM=1`), reloads ssh (not a restart: open
  sessions stay up), asks the running sshd what it offers and prints the effective values; `UNDO=1`
  removes the drop-in. The console login with the root password still works. A rerun checks the
  safety net: a timer still armed is left armed, a lost one is re-armed, a confirmed drop-in only
  reloads. Tested in the ARM64 container with the real OpenSSH server
  (`scripts/pi/container-test/ssh-keys-only-scenarios.sh`); the command guard's test lists stage 15
  as an "ask". Not yet run on the Pi. The Pi stage command lines in `PI-SETUP.md` are now marked as
  Git Bash (PowerShell's `cat` sent the Pi nothing).

### Orange Pi (D-112, D-113)

- **Stage 13 lets players make level-1 characters in Actor Studio at session 0:**
  `scripts/pi/remote/13-player-creation.sh` installs our Actor Studio fork build (`2.10.5-aitool.4`,
  pinned by version and sha256) and sets the world settings character creation needs. The zip is
  checked against the pinned checksum and listed before anything is extracted (no absolute paths,
  `..` parts, backslashes or links; `module.json` must say the right id and version); the old module
  folder moves to `prev-<time>/modules`, never deleted, and a second run at the same version changes
  nothing. Then, in each world, a headless Chromium joins as the world's GM
  (`scripts/pi/remote/player-creation-settings.mjs`, login from `world-<id>.env`, never printed) and
  sets Foundry's `ACTOR_CREATE` permission for Player and Trusted Player (the roles already there
  stay), Actor Studio's `enableEquipmentSelection`, and its equipment source
  `dnd-players-handbook.equipment`, and turns Actor Studio's per-user `usage-tracking` off for
  every user who has it saved as on; it reads the values back after a reload and fails on any
  mismatch. `options.json` goes back to the world it launched before, and a failed run puts it, the
  old module, Foundry and the Assistant GM browser back. The pinned build is the fork's
  `2.10.5-aitool.4` release, checked against its SHA-256; a pinned `PENDING-RELEASE` (a build
  without a release yet) makes the stage refuse to run without `STUDIO_ZIP` and `STUDIO_SHA256`. Tested in an ARM64 container (download and checksum of `aitool.3` and the
  pinned `aitool.4`, skip on a second run, wrong checksum, `..`, absolute, backslash and symlink
  zips, a failed swap, and the restore path with a faked systemd); the in-browser part ran twice
  against the PC test server's licensed kit world. The stage refuses to stop Foundry while people
  are online or when `/api/status` cannot be read (`FORCE=1` overrides), never replaces a newer
  installed build without `ALLOW_DOWNGRADE=1`, and leaves Foundry and the Assistant GM browser as
  it found them (stopped stays stopped).

### Pi setup (stage 11, round 3 review of PR #294)

- **A kit world is only reset if it is a kit copy of the same world:** stage 11 now marks each kit world it
  makes (`flags["foundry-ai-tool"].kitOf` in `world.json`) and stops before anything changes when
  `KIT_WORLD` names an installed world without that marker for this `WORLD`, so a campaign run can no longer
  overwrite the Frostmaiden training world. The Pi's older `strahd-kit` is accepted for the Strahd campaign
  and gets the marker on its next run. `REPLACE_KIT=1` allows the replacement on purpose.
- **Suffix-only module versions are compared:** `2.10.5-aitool.4` against `2.10.5-aitool.5` now compares the
  counter instead of staying unsure, so an older Pi copy of a `-PiModules` module is refused and a newer one
  is accepted.
- **Clearer messages:** the stage 11 header describes how modules are handled now (a push-back keeps newer Pi
  copies, a second world's modules need `SHIP_MODULES=1`), the older-module refusal says where to update, and
  the `-PiModules` example in `push-world.ps1` uses `-Modules ''`.
- **Old Assistant GM driver is refused:** stage 11 now stops before anything changes when an extra GM is
  involved (`EXTRA_GM_USER`, or a world's env file that names one) and the installed stage 5 driver predates
  the extra GM, which it would silently ignore. Run stage 5 again first.

### Orange Pi (Part C follow-up)

- **`set-dashboard-access.sh`:** whitespace and newlines are now removed from the `--team` value
  like every other answer, so a value with a newline can no longer write an extra line into
  `dashboard-access.env`. The one-time link note and the guide now say the browser's history
  may still list the first visit with the token: open the link in a private window or delete
  that history entry.
- **Stage 11:** the "no Foundry connection in the bridge log" warning was a false alarm (the
  bridge does not log connects). It now looks for an established TCP connection on the bridge's
  Foundry port 31415, still only a warning.

### Orange Pi (Part C, D-075)

- **Stage 12, Cloudflare Tunnel:** `scripts/pi/remote/12-tunnel.sh` installs `cloudflared` from
  Cloudflare's signed apt repository (key pinned by fingerprint) as the service
  `foundry-ai-tool-cloudflared`, in token mode. The tunnel token is read from a root-only file
  through systemd's `LoadCredential`, never from an argument or an environment variable, and the
  unit does not start without it. Optional `FOUNDRY_PUBLIC_HOST` sets Foundry's `hostname`,
  `proxySSL` and `proxyPort` 443. It opens no port and changes no firewall, SSH, network or
  Tailscale setting. `set-tunnel-token.sh` is the helper the user runs in their own SSH session:
  it reads the token without showing it. The dashboard's service (stage 5) now also reads an
  optional `/etc/foundry-ai-tool/dashboard-access.env` for the Cloudflare Access settings, a file
  stage 7 never rewrites, written by `set-dashboard-access.sh` (the user runs it: it validates the
  answers, makes the GM token and shows it once). Nothing was run on the Pi.
- **Docs:** [Remote access](docs/dev/REMOTE-ACCESS.md) has a "Part C" section with plain steps
  (domain, Zero Trust team, tunnel, Access policies for the players and the GM, a service token
  for the GM's Obsidian plugin, testing from a phone, removing a player); the Pi guide lists stage 12.

### Orange Pi (D-097)

- **Plan B push-back, the world goes back to the Pi after the night:** `scripts/plan-b/push-back.ps1`
  builds the bundle from a played Plan B copy (it refuses while Plan B runs and when the copy was
  never played) with `push-world.ps1 -PushBack`: the world keeps the Pi's own Gamemaster password
  (`world-refs.mjs --gm-password-ok`), and `MANIFEST.txt` records the Pi backup Plan B started from.
  Stage 11 takes such a bundle only with `REPLACE_WORLD=1 KIT_WORLD=` and the Pi's world env file,
  and refuses when the Pi's world has a document created or changed after that backup (it lists
  up to five, names only) unless `REPLACE_NEWER=1`. The Pi's old copy goes to `prev-<time>` either
  way. A rerun after a late failure passes the check (documents the same as in the bundle and the
  ones stage 11 provisions do not count), and a module the Pi updated after the backup is kept, never
  downgraded. Runbook: `docs/dev/PLAN-B.md`, "After the night".
- **Plan B, the Pi is down on game night:** `scripts/plan-b/` runs the Curse of Strahd world on
  the admin's PC from the Pi's newest backup copy (`E:\PiBackup\restic`, read without a lock).
  `restore.ps1` restores Foundry's data, the bridge vault, the dashboard state and the Assistant GM
  login into `C:\FoundryPlanB` and installs the Foundry version the world needs; `start.ps1` starts
  Foundry, the bridge, the dashboard and a headless Assistant GM (rehearsal ports by default, the
  Pi's own ports with `-GameNight`, which refuses while the Pi still answers); `check.ps1` says
  whether the world and the module link are up; `stop.ps1 -Clean` refuses to delete a world a
  night was played on until it is back on the Pi; `connectors.ps1` points Claude Desktop's
  connectors at Plan B and back. The spare tunnel (`-Tunnel`, `set-tunnel-token.ps1`) is finished
  once Part C is live. Runbook: `docs/dev/PLAN-B.md`; the GM's side is in the game night runbook.

### Plan B

- **A full rehearsal on this PC (2026-10-12):** restore from the newest Pi backup, start, check, stop and the push-back build ran on the rehearsal ports (30100, 31614, 31615, 3300); restore to a running Plan B took 37 seconds on the second run. The timings and what was not rehearsed are in `docs/dev/PLAN-B.md` ("Rehearsal record").
- **`check.ps1` waits for the Assistant GM:** right after `start.ps1` it used to report the module link as a problem for up to a minute; it now waits up to 90 seconds (`-WaitSeconds`) while the Assistant GM runs.
- **`stop.ps1` no longer warns about a port that is only closing:** it looks for five seconds before saying a port is still in use.

### Developer tools (D-103)

- **Project dashboard, step 1:** `npm run project-dashboard` serves a local developer page on
  `127.0.0.1:3200` (it rejects any other `Host` header) with the lanes table (busy, waiting or stale;
  context amber from 200k and red from 250k; a "do not reuse" badge; minutes until each waiting
  session's cache goes cold; the lane cap count), plan gauges, the test server lock, pull requests
  with their checks and CI on main, and this week's tokens per day. `npm run project-dashboard --
--lanes` prints the lanes table. One scanner reads only whitelisted keys of the Claude Code
  transcripts, incrementally, and writes `snapshot.json` to `~/.foundry-ai-tool/project-dashboard`.
- **Plan meter plugin:** a small Claude Code plugin (`scripts/dev/project-dashboard/plan-meter`)
  writes the 5-hour and weekly plan figures after each turn, since the desktop app's Code tab runs
  no status line.
- **Test server lock (D-101, D-102):** `pwsh scripts/test-env/lock.ps1 take | release | queue |
leave | status` keeps `lock.json` in the test environment's root; `status.ps1` shows the holder.
  `take -Force` takes over from a crashed holder or skips a dead queue head (entries older than 4
  hours are flagged), and a damaged `lock.json` is refused instead of read as free.
- **Project dashboard, step 2:** a versions panel (Foundry, dnd5e and every module on the PC test
  server, on the Orange Pi through one read-only `cat` over SSH, and the newest online, four times
  a day; `npm run project-dashboard -- --versions`), measured Usage rows and a weekly summary that
  the page writes to the vault notes `Usage log (measured).md` and `Usage weekly (measured).md`
  (each PC owns its own section), and a session-notes watchdog (red when a recording has no notes
  within 24 hours, amber when paused on the usage limit).
- **Vault wrapper (D-102):** `npm run vault:sync -- push -m "message" <paths>` pulls with autostash,
  commits only the given paths and pushes. The dashboard uses it hourly at most, and only while
  the rest of the vault is clean and nothing is left unpushed (it waits and warns otherwise); its
  pull never stashes, only fast-forwards.

### Session notes (D-097)

- **Recordings are kept:** the PC's audio is no longer deleted 14 days after approval (D-097
  replaces D-072). The bot's recording notice and the dashboard now say the audio is kept until a
  player asks for theirs to be deleted. `session-notes cleanup` is a manual tool and needs
  `--days N`; `auto.ps1` no longer runs it. The README has the steps for a player who withdraws.

### Release workflow (audit M1, M2, L1)

- **Pinned actions:** every action in `release.yml` is pinned to a full commit SHA with its version in a comment.
- **Pinned NSIS:** the installer build installs NSIS 3.10 from Chocolatey by version and prints `makensis /VERSION`.
- **Checksums:** the release publishes `SHA256SUMS.txt` for the uploaded files.
- **Tag name:** the tag reaches shell steps only through `env:` and must match `vX.Y.Z` (optional `-suffix`); `build-nsis.js` passes it to `makensis` as an argument list.

### Orange Pi (D-126)

- **The Pi builds the newest release tag, not a fixed one:** stage 5 and `rebuild-drill.ps1` pick the newest plain
  `vX.Y.Z` tag on GitHub unless `TOOL_REF` (`-ToolRef`) names another ref, and stop if there is no such tag, if the newest is older than v0.22.0, or if the Pi already runs a newer release tag
  than the one found.
  The release steps are written down in `docs/dev/RELEASING.md`.

### Room setup: Scene Levels, stairs and hazards (I-133, I-122; still off by default)

- **`plan-room-setup` gets three more actions.** `levels` adds Scene Levels (floors with an
  elevation range and an optional background image) to a scene. `stairs` makes a Region with
  Foundry's change-level behavior that joins two or more levels. `hazard` makes a Region with
  difficult terrain, a darkness change, or an existing Active Effect applied while a token is inside.
  Regions can now name the level they belong to. No code behaviors (macros, scripts) are used.
  Same plan, confirm and Undo, and the same switch "AI Tool: Room setup (writes)". Level changes
  show in Recent Changes.

### Room setup tools (I-133; ships off)

- **`plan-room-setup` (build set):** Claude sets up scene parts with Foundry 14 Regions, in grid
  squares counted from the map's top left. `teleport` makes an entry rectangle that moves any token
  entering it to an arrival rectangle, on the same scene or another (optionally both ways, optionally
  asking the player first). `spawn` makes a labelled room rectangle and puts tokens from actors on
  free squares inside it, hidden from players unless asked otherwise (Foundry has no spawn-on-enter
  behavior, so the tokens appear when the plan is applied). The usual plan, confirm and Undo apply;
  Undo removes everything the plan made. Off by default: the module setting "AI Tool: Room setup
  (writes)" must be on. Scene Levels and more region kinds are a follow-up.
- **Module:** new read-only bridge query `planRoomSetup` and the feature switch `room-setup`.

### Rules check (I-126)

- **`check-action` (play set), read-only and off by default:** before an attack, spell or item is
  used, Claude can check whether it looks legal and say why: whose turn it is, what it costs, the
  distance to a target against the range, and the spell slots or uses left. It changes nothing and
  cannot see which actions were already spent this turn. Turn it on with the world setting "AI
  Tool: Rules check".

### Live play (I-112)

- **Scene dressing now shows in Recent Changes with Undo.** Placing an area template, clearing
  templates, changing the darkness or global light, adding or removing a map pin and giving loot
  to a character used to write at once and leave no trace. They are now planned changes like
  damage and conditions: Claude shows the plan, the change is listed in the dashboard's Recent
  Changes, and Undo puts it back (the old balance, the removed item, the old darkness). Removing a
  template or a pin still asks for the second, destructive confirm. They follow the "AI Tool: Live
  play (writes)" switch, and "apply without confirming" covers them too, except when something is
  removed.
- **Six tools replaced by two.** `plan-scene-change` (actions template, clear-templates, mood,
  note, remove-note, loot) replaces `place-measured-template`, `delete-measured-template`,
  `set-scene-mood`, `add-map-note`, `delete-map-note` and `drop-loot`. `play-playlist` plays or
  stops a playlist by name (music was part of `set-scene-mood`; it stays direct, there is nothing
  to undo). The bridge now serves 84 tools; the play set has 29.
- **Loot reports bad item UUIDs** in the plan (`skippedItems`) instead of skipping them quietly,
  and a loot plan lists only the five dnd5e coins.
- **Readable lines in Recent Changes** for darkness, global light, coins and map notes (a map note
  is named by its label).

### Scene restore (Backlog scene-restore-big)

- **Big restores in batches:** a restore over the 200-change plan limit (Castle Ravenloft has 2,091 walls) is planned as a chain. Each plan holds the next 200 changes and says how many are left; apply it and plan again. Every batch is undone on its own.
- **`recentCopyOk`:** skips the "changed under 5 minutes ago" refusal for a hand-made copy of the world. A copy Foundry has open is still refused.

### Plan B (scene restore follow-up; Backlog scene-restore-extract)

- **`extract-scenes.ps1`:** restores only a world's scenes database from the newest backup into a folder of its own (read-only on restic, says how old the snapshot is, prints the folder for `backupPath`). `plan-scene-restore` and PLAN-B.md name it instead of a second `restore.ps1 -Root`.

### Scene restore (I-128; ships off)

- **`plan-scene-restore` (play set):** puts a scene's walls, lights, tiles and tokens back from a
  copy of the world, for a map the GM broke by hand (Undo covers AI changes only). It compares the
  live scene with the backup copy and plans the difference as one guarded change: what is added
  back, removed, moved or changed, with the usual confirmation (deleting needs the second one),
  Undo and an entry in Recent Changes. Tokens keep their current hit points and effects. Off by
  default: the module setting "AI Tool: Scene restore (writes)" must be on. Reads the backup
  with Foundry's own `classic-level`, so nothing new is installed. Design and use in
  `docs/dev/PLAN-B.md`.
- **Module:** new read-only bridge query `getSceneState` and the feature switch `scene-restore`.

### Storage space notices

- **Discord DM from the recorder bot:** every 15 minutes the bot reads the Pi's space check file
  (`/var/lib/foundry-ai-tool/space/status.json`, or `FOUNDRY_AI_SPACE_STATUS`). It DMs the owner once
  when free space gets low or critical (or the check goes stale), reminds at most once a day while
  it stays bad, and sends one "back to normal" DM. The owner is `DISCORD_OWNER_ID` when set,
  otherwise the Discord application's owner (for a team, the team's owner user). A failed DM is logged at most once a day. A missing file says nothing.
- **Dashboard banner:** a GM-only banner (yellow for low, red for critical) from the new
  `GET /api/space` route; players' pages never ask for it. A stale check shows only in Module
  Diagnostics. No banner when there is no status file.
- **Shared reader:** `shared/src/space-status.ts` parses and checks the status file (version 1) and
  never throws; the bot keeps an identical copy, kept equal by a test.

### Tests

- `scripts/pi/space-check.test.mjs` (CI step "Pi space check"): the stage scripts parse, the checker's
  JSON follows the contract, job blocking and `lastJob`, and the PC helper's levels and Pi-status
  handling. The remote command guard test now includes stages numbered 10 and up.
- **Remote command guard** (`.claude/hooks/guard-remote-commands.mjs`): two patterns backtracked
  without end (`ssh host cat file` with no pipe after it, and `rm -rf -rf -rf ...` with no target).
  They are linear now, with tests for those commands and a timing guard; nothing it blocked before
  is allowed now.

### Test kit (D-110)

- **Module control sweep inside Foundry:** a new scenario, `foundry-controls`, opens, clicks and checks every
  control the module adds inside Foundry as the GM and as a player: the AI Tool scene controls, the Changes,
  Handouts and Tarokka windows (with a guarded damage change planned, applied, undone and redone from the
  window), the settings section and its menus, the join page look, the journal status toggle and the roll
  request card. A player must not see or call any of them. The sweep puts back what it changed in cleanups
  that try every put-back, and a row fails on a console error of either page. The GM guide link is read
  without opening a tab. Sizes: smoke, full and long (the scenario adds several minutes to a smoke run).
- **Report numbers:** the scenario attaches `foundry-controls` (one row per control and role),
  `foundry-timings` (milliseconds for opening each window and for the guarded round trip) and
  `foundry-control-classes`. A unit test keeps the table in step with the usage catalog and with the drivers.

### Test environment

- **A second test server for kit runs:** test server B (`C:\FoundryTestB`, Foundry 30002, bridge
  31524 and 31525, dashboard 3101) runs on the same Foundry install and licence as server A, with
  its own data folder, module copy, vault, logs and lock. `npm run kit:run` uses B by default
  (`--server A` for the old behaviour), so a long kit run no longer blocks `live:roundtrip` on A.
  Every test-env script takes `-Server A|B` (default A, or `FOUNDRY_TEST_SERVER`); the ports live
  in `scripts/test-env/servers.json`, read by the scripts and the kit. `server-b.ps1` creates and
  refreshes B from A. The start alerts hook also reports B's lock.
- **Three local test servers (A, B, C):** server C (`C:\FoundryTestC`, Foundry 30003, bridge
  31534/31535, dashboard 3102) joins A and B, all with the same `ai-tool-test` world and package
  versions. Every `scripts/test-env` script takes `-Server A|B|C`; each server has its own lock, so
  a lane takes any free one. `server-b.ps1 -Server C` sets C up from A. Owner-only on localhost.

### MCP server (D-114)

- **Tool wording from the tool-pick test:** every connector's instructions now tell Claude to answer in the language of the latest message (English gets English, Danish gets Danish, not Norwegian or Swedish), and every connector that serves only some of the sets tells Claude to name the set to switch on before looking anything up when a request needs a tool that is not in its list. `roll-initiative-for-npcs` says that "the monsters" are the NPC combatants, not a name, and `plan-actor-change` says it does not level up characters. In the test, wrong-language replies to Danish requests went from 27 of 74 (Haiku) and 21 of 137 (Sonnet) to 0, and switch tests went from 65 to 68 of 68 (Haiku) with no loss in tool pick.

### MCP server (D-109)

- **One size cap for every tool result Claude gets:** a result over 100,000 characters (Claude Desktop handles about 150,000 per call) is cut, with a note that says how much was left out, that the JSON is incomplete, and how to ask for less or a different part, naming the tool's own parameters (`limit`, `since` and the like first). Only the Claude Desktop entries apply it; the dashboard still reads every result in full. Tests cover the guard and the tools whose results grow with the world (chat log, session log, changes, compendium and creature searches, journals).

### TV table viewer (tv-login, G1)

- **`plan-table-viewer` (admin set):** plans a Foundry user for the TV at an in-person session
  (default name "Table"): Player role, no password, owns nothing. A guarded change with the usual
  confirmation, an entry in Recent Changes and Undo (which deletes the user). Refuses when a user
  of that name exists. New feature switch "AI Tool: Table viewer (writes)", on by default.
- **`scripts/tv/start-table-viewer.ps1`:** opens Edge or Chrome full screen on Foundry with its
  own profile folder. `-Setup` once for the first sign-in (the Cloudflare email code). Foundry's
  own login lasts 24 hours, so the script also watches the browser (a debug port on 127.0.0.1
  only) and, whenever Foundry's join page of that game shows, joins as Table by itself. Later
  runs, also after a restart or a new day, go straight to the map. The script stores no secret;
  `-NoAutoJoin` turns the watching off.
- **Docs:** new GM guide "The TV at the table" (`docs/gm/tv-table-viewer.md`).

### Dashboard (I-127)

- **Version tracker (off by default):** a Versions panel in the new dashboard shows what is installed against the newest release for Foundry, dnd5e and each module, and the last test-kit result. Switch it on with "Version tracker" in the Advanced menu; GM only. The newest versions are checked online at most every six hours.
- **Module:** `get-modules` now also lists each module's manifest url.

### Demo videos

- **One compose command for finished videos:** `npm run demo:compose -- <manifest.json>` builds every cut (a master, a day-one cut and the feature clips) at 1440p60 from the take folders (`steps.json` with focus boxes) and the narration tool's output (WAV, `timing.json`). Each step lasts its narration, using speed ramps or a held push-in instead of frozen frames. It adds an eased zoom on the focus boxes, an optional cursor and click ring, ducked music and loudness normalisation to -16 LUFS, cross-fades between chapters, and burned-in captions as a second export (plus SRT, VTT and YouTube chapters). A 540p draft and a still at each step start come first, for review. It replaces the GM video's private `stitch.mjs`; see [DEMO-RECORDINGS.md](docs/dev/DEMO-RECORDINGS.md).

### Demo recordings (GM video polish)

- **Quarter-frame glitch fixed:** `t.shot` no longer calls `page.screenshot` on the window OBS is
  recording (it made the page draw at 1x for a few frames, so the recording showed the picture in
  the top-left quarter of the frame, once per shot). The PNG is cut from the finished video instead.
- **Cursor and click ring:** the demo cursor is now a smoothed blue dot with a ripple ring on every
  click (CSS only).
- **Focus boxes in `steps.json`:** a step records the box (fractions of the frame) and time of the
  last element `humanClick`, `humanHover` (new) or `humanType` worked on, for an automatic zoom in
  the video; `t.focus(locator)` picks the element by hand.

## v0.21.0 (released 2026-10-04): session notes into Foundry, My character, the Obsidian theme and Library by book, the Orange Pi bring-up

**Wire contracts are unchanged** (module id, ports, `foundry-mcp-bridge.*` method names, settings
namespace); a bridge reply's `error` may now carry an optional `code`. The bridge still serves 88
tools. Update the module and the bridge together. This is the first release the Orange Pi builds
from (stage 5).

### Security

- The dashboard verifies Cloudflare Access's signed login token (signature, issuer, audience,
  expiry) and never trusts the plain email header; new settings `CF_ACCESS_TEAM_DOMAIN` and
  `CF_ACCESS_AUD` replace `CF_ACCESS_EMAIL_HEADER` (I-022, closes P-038; PR #97).

### Session notes into Foundry (D-087; PRs #85 to #87)

- **Session notes go into Foundry by themselves:** after a recorded session, the Recap, GM
  summary and Scenes pages (Danish first, English below) land in a GM-only journal in the folder
  "Session notes" as soon as Foundry is open with writes on and the new switch "AI Tool: Session
  notes (writes)" (off by default) is on. Each put is in Recent Changes and the Live Feed with an
  Undo, which refuses once the Recap was revealed or a page was edited. The Recap waits in the
  reveal queue; revealing it (or "Approve without revealing") starts the audio clock.
  `session-notes publish` stages the notes on the bridge (host-only control method
  `session_notes`) and writes `approved.json` back (PR #85).
- The Obsidian mirror renders session-notes journals with their page text without an opt-in, and
  a play session's note links that day's session notes (PR #85).
- **The After view's session notes card (PR #87):** waiting, in Foundry or approved, with Read,
  Approve without revealing, Undo and Put in Foundry; GM only. Dashboard GM routes
  `/api/session-notes` (list, read, put, approve) (PR #85).
- Changed: an apply or undo of a guarded change now answers after its listeners have updated
  their state; control-channel errors may carry a stable `code`. `live:roundtrip` also checks
  session notes (stage, automatic put, undo, manual put) and needs "AI Tool: Session notes
  (writes)" on in the test world (PR #85).
- An apply or undo waits at most 5 seconds for the tool's own follow-up work (such as the session
  notes state) before it answers (PR #86).

### Dashboard

- **My character (I-096; PR #93):** a private read-only character page per player (`/me`) with
  At the table, Paper 2024 and Paper 2014 views and a print layout; each player sees only the
  characters they own. The GM makes, replaces and removes the links under Advanced, Player links.
  Module query `characterSheet` and bridge control method `character_sheet` (read-only, not an
  MCP tool).
- **Place the party here (I-097; PR #91):** puts every party member without a token on the scene
  you are looking at onto the nearest free squares around the centre of your view (or at a token,
  map note or square when Claude places them, `plan-party-change` action `place`), each token at
  its own size; one click with Undo.
- **Help inside the dashboard (I-064; PR #78):** feature cards in the Before view (on or off, what
  each does, when to turn it on), a "?" on every panel that opens the GM guide in a side panel
  (built in, works offline), and a new GM guide page "Features and when to turn them on".
- The "?" stays on the After view's stats and session notes cards (PR #89).
- Demo: takes for the new screens (the turn-order strip's one-click damage, Ready for session and
  feature cards, the After view's stats) (PR #89).
- Docs: the Orange Pi guide is rechecked for bring-up: players reach Foundry through Cloudflare
  Tunnel and Access (D-075), a list of what this PC needs, the licensed-content copy, and NVMe as
  root filesystem with boot from the card (PR #92).
- Demo kit: `--world` for another demo world (`ai-tool-demo-<name>`) and takes kept outside the
  repo (a file path; helpers as `t.lib`); `reset-demo-world.ps1 -World/-Source/-Title` (I-061;
  PR #95).

### Obsidian (I-099, I-100; PR #103)

- **The Library by book:** the Library is sorted by kind, then by book
  (`Library/Spells/Player's Handbook (2024)/`), with `book` and `page` properties, one base and
  one hub note per book (every Library note links its book, so Obsidian's graph groups them), and
  notes about the world follow Foundry's own folders. Notes move once, by rename, and an edited
  note stays put.
- **The vault takes the dashboard's theme:** the Obsidian plugin styles the whole vault in Neutral
  or The Veil (the dashboard's fonts and colours), with a stat block card for `[!statblock]`, a
  locked GM look for `[!secret]`, quiet mirror banners, read-aloud boxes, the session stats as
  cards and the d20 spread as bars. The look keys on each note's `type`, never on folders.
- **One theme per world, both ways:** picking Neutral or The Veil in the plugin's **Theme**
  setting also sets the dashboard's theme, and a pick in the dashboard reaches Obsidian within 30
  seconds. **Off** turns the styling off in that Obsidian only.
- The release zip also carries the theme as two CSS snippets (`snippets/`) for a vault without the
  plugin, such as the player vault, and the fonts' licences (`FONT-LICENSES.txt`).
- **Fewer loose notes in the graph:** an NPC note links the Library monster it was made from
  (the module now exports each actor's `_stats.compendiumSource`), a scene whose own journal is
  unset or gone links the journal named like its folder, and the campaign stats note links every
  session note and PC stats note. Every mirror note re-renders once (render version 6).

### Orange Pi (D-068)

- **Stage scripts for bring-up** (`scripts/pi/remote/`): health check, Node 24, Foundry as a
  service started with `--noupnp`, Tailscale; each safe to run again. Tested in an ARM64 Debian 13
  container with the real Foundry 14 build. The Pi guide gets a section for a UniFi gateway (PR
  #101).
- **The recorder bot runs on the Pi** as a service (`foundry-ai-tool-discord-bot`; checked on
  linux-arm64 with Node 24), and `tools/session-notes/pull.ps1` copies finished recordings from the
  Pi to this PC over SSH with a checksum check (step 0 of `auto.ps1` when `FVTT_PI_HOST` is set);
  `session-notes publish` takes `MCP_CONTROL_HOST` (PR #100).
- The remote command guard blocks the "ask" list too in bypass or auto permission mode, where an
  approval prompt would be answered without the user (seen in the first live test).
- **A safety guard for remote commands:** a Claude Code hook (`.claude/hooks/guard-remote-commands.mjs`)
  checks every command sent over ssh, scp or rsync, including the scripts fed into it. It blocks
  what could make a machine unusable (deleting `/` or a system folder, formatting or overwriting a
  disk, removing root) and asks the user before users and groups, partitions, removing packages,
  reboots, firewall, SSH and network changes. The Pi guide lists the safety rules and the nightly
  system snapshots.
- The guide uses Raspberry Pi Imager instead of balenaEtcher (Etcher's check step crashed on
  Windows); `find-pi.ps1` waits for DietPi's first boot to finish before it records the Pi's SSH key
  (the first boot swaps the SSH server, which changed the key); stage 3 no longer leaves
  `/opt/foundry` readable only by root.
- **Snapshots on this PC:** `scripts/pi/pull-snapshot.ps1` copies the Pi's newest `dietpi-backup`
  snapshot over SSH into `E:\PiBackup` as one `tar.zst` archive (read-only on the Pi, test-read
  before it is kept, 14 daily plus 8 weekly kept, logs), and `scripts/pi/register-snapshot-task.ps1`
  runs it daily and at logon as a hidden scheduled task. The guide has a restore section.

### Module

- **Themed dice (I-085; PR #83):** with Dice So Nice, two dice colour sets match the dashboard
  themes ("AI Tool: The Veil" and "AI Tool: Neutral"); the GM picks the table's default once in
  Dice So Nice's Dice Roles.

### Fixes

- The session log measures HP changes per token: after a reload, or with several tokens of one
  monster, damage is no longer logged against the base actor's or another token's hit points (it
  could show as healing) (PR #79).
- Docker: the image builds again (the runtime install no longer runs the git-hook setup) (PR #80).
- The session log counts damage that hits temp HP ("took 10 damage (10 to temp HP)"); temp HP
  gained or restored by an Undo is not logged as healing (PR #82).
- Session notes whose journal was deleted by hand in Foundry go back to waiting, so "Put in
  Foundry" puts them back (PR #96).
- The After view's "Went down" card also counts heroes who dropped outside a fight
  (`pcDownsByName` in the session stats; PR #98).
- **Snapshot task survives PowerShell updates:** `scripts/pi/register-snapshot-task.ps1` points the
  task at the Store's stable `pwsh.exe` alias in `%LOCALAPPDATA%\Microsoft\WindowsApps` instead of
  the versioned install folder, which moves with every PowerShell update.

### Development

- **Changelog fragments (D-089):** a pull request adds its CHANGELOG entry as its own file in
  `changelog.d/`; `npm run changelog:fold` moves them into "Unreleased" (CI checks them with
  `npm run changelog:check`). No separate upkeep pull requests any more.
- CI runs once per pull request (on `pull_request`, and on pushes to `main`), not twice.
- **Token usage report:** `python scripts/dev/usage-report.py [since]` sums Claude Code usage per
  session from this PC's transcripts (cache reads, writes and output, weighted like API prices), to
  spot sessions whose context grew too large.

### Docs

- The Curse of Strahd plan, the Obsidian plan and the roadmap are marked historical (frozen
  2026-10-04), each with a short note on what changed since they were written.

## v0.20.0 (released 2026-10-03): undo for live play, the write gate, the design pass, pre-flight and prep, the party panel, the Obsidian plugin and library, GM guides

**Wire contracts are unchanged** (module id, ports, `foundry-mcp-bridge.*` method names, settings
namespace). The bridge serves 88 tools (91 in v0.19.0): ten old direct-write tools became three
plan tools with Undo. Update the module and the bridge together; see "Upgrade notes" at the end
of this section.

### Write gate (P-036)

- **"Allow Write Operations" is now a real read-only switch.** Every bridge handler that changes
  the world (actors, items, features, ownership, tokens, scenes, combat, damage, conditions,
  journals, chat and roll messages) is refused while it is off, whoever asks (Claude or the
  dashboard). Before, only some handlers checked it: ownership, token vision and light, adding
  items and features, damage, conditions, combat and chat did not. Reads always work. A test fails
  when a new handler is not classified as write or read (`packages/foundry-module/src/write-gate.ts`).
- Deleting tokens and changing actor ownership now need a GM user (`requiresGM` was declared but
  never read); `setTokenVisionLight`, `createActorFromCompendiumEntry` and `addActorItems` run the
  same permission checks as their neighbours (including the actors-per-request limit).
- Upgrade note: with the switch off, the dashboard's own actions (post to chat, GM Actions) are
  refused as well.

### Pre-flight check (I-068, I-067, I-076; PR #14)

- **Pre-flight check.** New read tool `get-preflight` (prep set, 91 to 92 tools) with a module
  query `getPreflightScan`: Foundry link, module and bridge versions (mismatch banner, PB-10), write
  switches, secrets in world settings (masked), names players can see that match a secret term,
  module conflicts, Obsidian and the play session. The dashboard gets a Pre-flight drawer with the
  automatic checks, GM Actions and /player checks, and hand-ticked items.

### Session prep digest (I-045; PR #22)

- **Prep drawer and `get-prep-digest`.** A new read tool (prep set, 92 to 93 tools) and a "Prep"
  drawer in the dashboard header gather what a GM needs before the next session: last session
  from the bridge vault (scenes in order, fights, deaths, what happened, handouts revealed; it works
  after a Foundry reload), open quests and campaign parts, the GM's "Next session" journal, the
  handout queue, bosses on scenes, the pre-flight result and recent changes. Facts only, no AI
  needed; the prompt `prep-next-session` reads them first. The module adds a read-only query
  `getPrepScan`.

### Cookbook (I-083; PR #21)

- Ready-to-use requests for the GM before, during and after a session, a player cookbook, and a
  test that the docs name only real tools and prompts. The GM cookbook and the dashboard guide
  describe the Prep drawer.
- A recipe to describe a scene from the adventure, from the journals in your world (PR #34).

### Boss prompts and handout reveal queue (I-070, I-039; PR #19)

- **Boss prompts (I-070):** legendary action and resistance pips, a lair reminder and reaction
  ticks in the combat tracker, off by default.
- **Handout reveal queue (I-039):** queue pages per scene, Reveal next in one click, reveal to
  chosen players, and a per-player seen log in the new Handouts drawer.

### Party panel (I-079; PR #27)

- **Party drawer and two tools.** A 🛡 Party drawer in the dashboard header shows the dnd5e 6
  group actor: each member's HP, AC, passive Perception, conditions, exhaustion, hit dice, death
  saves and tokens, the travel pace, and three actions: set the pace, add the party's tokens to
  the encounter (or start one), and post dnd5e's short or long rest request card. New tools
  `get-party` and `plan-party-change` (play set, 93 to 95 tools) and the switch "AI Tool: Party
  (writes)", off by default. Every action goes through plan, confirm and undo; a rest card can be
  undone only while nobody has rested from it.

### Obsidian companion plugin (I-059; PR #31)

- **Obsidian plugin.** A desktop plugin for the GM's vault (`packages/obsidian-plugin`): Open in
  Foundry from a mirror note, live handout status in the status bar, Reveal to players as a plan
  the GM confirms in the dashboard, and the handout reveal queue. It talks only to the dashboard;
  the GM token stays in Obsidian's secret storage. Install with
  `scripts/install-obsidian-plugin.ps1` or the new release zip `foundry-ai-tool-obsidian.zip`.
- The dashboard opens a plan's confirm window from the link `/?plan=<planId>` once GM Actions are
  on.

### Obsidian library (PR #50)

- **Obsidian:** NPC stat blocks, book images and tables in mirror notes, a Library of compendium
  content (`libraryPacks`), and a guard that keeps licensed text out of git.

### Undo for live play (F5, D-082, D-083; PRs #33, #35, #37, #38)

- **`plan-actor-change`** (play set) replaces `apply-damage-and-healing`, `toggle-token-condition`,
  `update-character-resource` and `clear-stale-conditions` (95 to 92 tools): damage, healing,
  temp HP, conditions and resources go through plan, confirm and undo, so every change can be
  undone in Recent Changes. An optional switch "AI Tool: Live play, apply without confirming"
  (off by default) skips the confirm for long fights (D-083).
- Guarded changes: readable diff labels (HP, temp HP, ownership, position and more), removing a
  status effect needs one confirm instead of two, and a second change to the same actor no longer
  blocks the first change's Undo (PR #33).
- **`plan-token-change`** (play set) replaces `move-token`, `update-token`,
  `set-token-vision-light` and `delete-tokens` (92 to 89 tools): token moves, edits and deletes can
  be undone, a deleted token's place in the encounter included (PR #37).
- **`plan-ownership-change`** (admin set) replaces `assign-actor-ownership` and
  `remove-actor-ownership` (89 to 88 tools): ownership changes can be undone, back to the default
  when the player had no entry (PR #38).

### Batch F and fixes (PRs #25, #28 to #30, #40, #42, #67, #74)

- **Actor pickers (I-017; PR #29):** the tool runner's actor pickers show the actor types each
  tool is for (PCs and NPCs, the ones on the current scene first; NPCs for the NPC builders), with
  a Show all actors button.
- **Live write sweep (I-016; PR #28):** `npm run live:sweep` runs every direct-write tool once on
  the local test world and cleans up after itself (a test-world-only helper deletes what it made).
- **Test scripts take `--world` (PR #67):** `live:sweep` and `live:roundtrip` also run on the local
  walkthrough world (`ai-tool-walkthrough`); every other world is still refused.
- Fixed: the live write sweep starts its test combat without `Combat#startCombat`, so a module
  that asks before starting combat (Monk's Combat Details) no longer stalls it (PR #74).
- Fixed: `switch-scene` could leave the GM's view on the previous scene after a quick switch back,
  so scene tools acted on the wrong scene (PR #28).
- Fixed: setting up spellcasting on an NPC left its spell slots at 0 in dnd5e 6; the slot counts
  are now stored as dnd5e keeps them, with the NPC's spellcaster level (PR #30).
- Removed: the Foundry module's own write audit log, which never saved anything in Foundry 14
  (`game.world` has no flags). The guarded-write log in the bridge vault is the audit trail (PR #25).
- Test env: `start.ps1 -World <id>` launches the test server into another world (the
  licensed-content kit world); an unknown world id stops the script before anything starts (PR #40).
- **Docs kept true in CI (F4, I-081; PR #42):** `docs/reference/tools.md` is generated from the
  tool catalog (`npm run docs:tools`) and replaces the stale TOOL_INVENTORY.md; markdownlint
  (`npm run docs:lint`) and an internal link and anchor check (`npm run docs:links`) run in CI;
  external links are checked weekly. Tool descriptions lost their em dashes and two references to
  tools that do not exist.

### GM guides (PRs #44, #51, #70)

- **"When a character dies" (I-050):** marking a death, the death log, Observer access for the old
  sheet, and bringing in a new character, with what the tool can and cannot do at each step; plus
  a cookbook recipe.
- **Prep drawer and `get-prep-digest` (PR #51):** "Deaths" is now "PCs who went down" and "NPCs
  who went down" (dropped to 0 HP; the tool never knows who died). The GM guide "Asking Claude"
  has one table of all feature switches, including "AI Tool: Ownership (writes)".
- **Troubleshooting (PR #70):** players who cannot apply their own effects (dnd5e's "Allow Player
  Effect Application"; for a spell on themselves, they target their own token first), features
  that do nothing on characters carried over from an older world, and D&D Beyond characters
  that import as an empty "New Actor".

### Design pass (D-085; PRs #60, #61, #63, #65, #66, #71, #73, #77)

- **Themes (PR #60):** the dashboard and the players' page get a theme picked once per world by the
  GM: Neutral (the README brand) or The Veil (the Curse of Strahd theme, with self-hosted OFL fonts
  and a per-screen mist setting).
- **First screen (PR #61):** the dashboard follows the evening. Before the session it shows
  Pre-flight and Prep, during it the Live Feed with the party, handouts and recent changes beside
  it, after it tonight's summary; the Tool Runner, the AI co-GM and diagnostics moved into an
  Advanced menu.
- **Ready for session (PB-17, PR #63):** one click in the Before view turns on Allow Write
  Operations, the Handouts, Live play and Party switches and GM Actions; End session turns off
  what it turned on. Dashboard only (bridge control method `session_switches`, never an MCP tool).
- **One click (PB-17, D-086; PRs #65, #66):** the GM's own non-destructive actions from the
  dashboard's purpose-built buttons (the party's pace and rest, Tarokka links and imports) apply at
  once with an Undo toast. A plan typed by hand in the Tool Runner, destructive changes (deletes,
  reveals) and plans from Claude or Obsidian still show the confirm window first. "AI Tool: Live
  play, apply without confirming" now covers only Claude's plans. Ready for session also turns on
  "AI Tool: Tarokka (writes)".
- **Combat strip actions (I-095; PR #71):** Damage and Condition on selected combatants are back
  in the During view's turn-order strip and apply in one click with Undo; initiative, turns and
  saves stay in Foundry; the strip is a slim row again.
- **Tonight's stats (PR #73):** the After view opens with the session's rolls, most damage, the
  highest roll and who went down, a link to the session note and Copy the stats for Discord. The
  bridge's play stats and the Obsidian session note gain the session's highest d20 roll by a hero
  (GM only; the Discord copy leaves it out).
- Stats: the highest roll is named even when dnd5e records no label ("Perception check"), with its
  natural d20 (PR #77).

### Demo recordings (I-082; PRs #53, #57)

- **Demo takes:** `npm run demo:take` resets the demo world, drives Edge with Playwright and records
  60 fps MP4 with OBS (1080p, 1440p or 2160p), with step timings and screenshots;
  `docs/dev/DEMO-RECORDINGS.md`.
- **Demo takes, round 2 (PR #57):** `npm run demo:export` (a 1080p copy, a README clip of 10 MB or
  less, YouTube chapters from steps.json), new takes handout-reveal, preflight and prep (I-095), and
  the table demo takes table-player-attack and table-phone; the demo world gets invented prep
  content and loses the leftover Tarokka journal.

### Voice tools (PRs #24, #26, #43, #45, #46, #48, #68)

- **Session notes (`tools/session-notes`):** the Claude writing step of the session pipeline on the
  subscription (`claude -p`): the transcript cut into scenes, notes in Danish and English with a
  GM-only section, a GM summary and a draft player recap, resumable after a usage limit; audio is
  deleted 14 days after a session is approved. `auto.ps1` runs one pass for a scheduled task.
- **Narration (`tools/narration`):** voiceovers for the GM videos on local voices (Danish and
  English), with captions, chapters, a pronunciation list and a listening check.
- **Narration, Danish voice tuned by ear (PR #43):** English game terms stay English (also in the
  Danish session notes), a pronunciation list (di-end-di for D&D, hitt pojnts for hit points), the
  click and static before each Danish sentence are cut, and only changed sentences are re-trimmed
  from the cached raw voice.
- **Discord bot: `rehearse` (PR #45)** tests the recorder without people: speaker bots play known
  tracks into a voice channel, the recorder's connection is dropped once, and every recorded track
  is lined up with its source (PASS or CHECK). Fixed: the recorder dropped ordinary Opus packets
  that happen to end in 0xFAFA as still-encrypted (about one lost 20 ms per speaker every 20
  minutes).
- Fixed: the transcriber no longer cuts a trailing `_<number>` from user names in our own
  recorder's files (Craig's naming rule applied to them), and rehearsals keep their prepared source
  copies out of the recording folder (PR #46).
- **Session pipeline: glued names are split (PR #48):** "stratser" becomes "Strahd ser" with a
  rules.json spelling; only exact names are fixed automatically, near matches and Danish endings
  stay suggestions, and a near match no longer swallows the neighbouring word ("ogvallaki" was
  "Vallaki", now "og Vallaki").
- **Transcriber falls back (PR #68):** before loading the model on the GPU, a child process tests
  it (one second of silence, stopped after three minutes); when that fails or hangs, the run
  falls back to int8 on the GPU, then the CPU, so an unattended run after a session still
  finishes. Failed attempts are recorded in the transcript JSON.

### Fixes (PRs #15 to #17, #55, #59, #64)

- **Conditions are logged once.** Automated Conditions 5e mirrors dnd5e conditions as a second
  ActiveEffect, so the live feed and the play log showed every toggle twice (P-026). A matching
  second event on the same actor within 1.5 s is dropped.
- **Legendary actions and resistances are logged.** dnd5e 6 stores them as `spent` and derives
  `value`, so neither recorder saw one being spent.
- **create-actor-from-compendium takes up to 50 actors,** the ceiling of the "Max Actors Per
  Request" setting, which still decides (P-062). The tool and the module stopped at 10 before.
- **link-quest-to-npc links for real** (P-040): it adds the NPC to a "Related NPCs" list and reads
  the page back; a link that did not save is an error. Before, it reported success while writing
  nothing. The module's `updateCampaignProgress` handler writes the same flag as the campaign
  dashboard's status toggles instead of only reporting success.
- **Smaller review defects (P-060):** a failed game-system check is no longer cached until
  restart; `drop-loot` refuses negative or fractional coins; placing actors on a scene audits after
  the write, not before.
- README: the intro no longer promises that the GM approves every change (D-077).
- Fixed: queueing a handout page from the dashboard no longer shows "GM Actions are off" or
  "Can't load the plan" (the page was queued anyway) (PR #55).
- Fixed: the dashboard no longer stops when the bridge's pre-flight answer has no checks list (it
  shows an "unknown" check instead); the co-GM model picker lists Opus 5.5, Sonnet 5.5 and Haiku
  4.5 (PR #59).
- Obsidian: a note whose name is taken gets a short hash suffix instead of the end of its id (no
  more "(000000)" on the official PHB's notes); existing notes keep their names (PR #64).

### Upgrade notes

- **Update the Foundry module and the bridge together.** The dashboard and the bridge use module
  queries that older modules do not have (Ready for session, the party, pre-flight and prep);
  the pre-flight check shows a banner when the versions differ.
- **Ten tools are gone, replaced by plan tools with Undo:** `apply-damage-and-healing`,
  `toggle-token-condition`, `update-character-resource` and `clear-stale-conditions` by
  `plan-actor-change`; `move-token`, `update-token`, `set-token-vision-light` and `delete-tokens`
  by `plan-token-change` (play set); `assign-actor-ownership` and `remove-actor-ownership` by
  `plan-ownership-change` (admin set). Saved prompts or notes that name the old tools need the
  new names; Claude finds the new tools by itself.
- **"Allow Write Operations" off now refuses every write**, the dashboard's own actions (post to
  chat, GM Actions) included. "Ready for session" in the dashboard's Before view turns on what an
  evening needs, and End session turns it off again.
- **New feature switches:** "AI Tool: Live play (writes)" and "AI Tool: Ownership (writes)" are
  on by default; "AI Tool: Party (writes)" and "AI Tool: Live play, apply without confirming" are
  off. The GM guide page Asking Claude has one table of all switches.
- The Claude Desktop entries (tool sets) are unchanged; re-run the installer, or replace the
  bridge files, to update the bridge.
- New release asset: `foundry-ai-tool-obsidian.zip`, the optional Obsidian companion plugin
  (`scripts/install-obsidian-plugin.ps1`).

## v0.19.0 (released 2026-09-30): M0 foundations + M1 Tarokka + M2 spoiler-safe player view + M3 Foundry 14 / dnd5e 6 pass (Curse of Strahd) + Obsidian O4 mirrors + tool sets

Groundwork from `docs/design/CURSE-OF-STRAHD-PLAN.md` step 0. **Wire contracts are unchanged** (module id,
ports, `foundry-mcp-bridge.*` method names, settings namespace). Two defaults change behaviour; see
"Upgrade notes".

### Repo tidy

- **One version number and one release workflow.** The root `package.json` is the only version;
  `npm run version:sync` stamps it everywhere and `version:check` runs in CI. `release.yml` is the
  only release workflow (tags `v*`: verify, module zip with a per-tag `module.json`, bridge zip,
  Windows installer). The old step that posted to the original author's foundryvtt.com package is
  gone.
- **Em-dash guard.** `npm run emdash:ratchet` fails when em dashes rise (`docs/history` excluded).
- Removed `test-bench/`, an unused macro and stray build output; `validate-manifest.js` moved to
  `scripts/`; `.gitattributes`; refreshed `.env.example` and `claude_desktop_config.example.json`.
- `CLAUDE.md` is no longer tracked (private project instructions).

### Gaps closed before v0.19.0

- **"Allow Write Operations" now covers vault-only changes.** Changes that live only in the bridge
  vault (Tarokka data, the Obsidian mirror settings) and their undos are refused while the switch
  is off, like changes in Foundry. The module reports the switch with the feature list; a module
  older than 0.19.0 does not, and the bridge then allows as before. Undoing a vault-only change now
  needs Foundry connected, like applying one.
- **Post to chat is always a whisper.** The dashboard knew only the GMs who were logged in; with none
  it posted Co-GM notes as public chat. Now it always whispers, and the module sends it to every GM
  user (or refuses) when no name is given.
- **Removing a player's data.** `npm run vault -- forget-user <world> <user> [--chat-only]
[--dry-run]` removes one Foundry user's play-log records (rolls, changes, chat text) and usage
  records from the bridge vault; then `npm run obsidian -- export` rebuilds the notes. It refuses
  while a bridge runs. The player and GM guides describe it.
- Module: the unused `lang/en.json` (settings that no longer exist) and its manifest entry are gone;
  a Discord library wheel committed by mistake is removed and `*.whl` is ignored. The release zip
  was installed through Foundry's own Install Module on the test server: `module.json` at the root,
  version 0.19.0.

### Tool sets (PB-12)

- **The 91 tools come in five sets:** core (20, look-ups and plan/apply/undo), play (37), prep (18),
  build (7) and admin (9). Each set is its own Claude Desktop entry (`foundry-mcp`,
  `foundry-mcp-play`, `-prep`, `-build`, `-admin`) with its own switch in the **Search and tools**
  menu, so a chat carries only the definitions it needs: core alone is about 12,800 characters,
  core with prep about 30,000, all 91 about 88,000. `FOUNDRY_AI_TOOL_SETS` picks an entry's sets;
  without it an entry serves every tool. The dashboard always has every tool.
- Prompts show next to their set (`rules-question`, `npc-improv` in core; the other four in prep).
  Each entry tells Claude which sets are off, so Claude names the switch instead of guessing.
- The installer writes all five entries and copies the `env` of an existing `foundry-mcp` entry
  into each; the uninstaller removes them all. A backend spawned by a second wrapper exits when
  another holds the lock instead of idling.
- Tests: every tool is in exactly one set, sets stay within a size budget, prompts use only their
  set and core, and `docs/reference/TOOL-SETS.md` matches the code.

### Link reliability (before the Orange Pi)

- **One bridge user.** A world setting picks which GM's browser holds the bridge link ("Any GM" by
  default). The bridge keeps every GM connection and switches to another when the active one
  drops, instead of going dark until someone reloads.
- **Reconnect forever.** The module retries every 1 s, doubling up to 30 s, with no attempt limit,
  and no longer writes connection timestamps into the world every 30 s.
- **The dashboard says when Foundry is gone.** A banner appears when Foundry has not been connected
  for 2 minutes; the bridge logs `link-down` after 5 minutes and `link-up` when it is back.
- **Slow writes keep their undo.** Guarded writes wait up to 120 s, then ask Foundry what happened,
  so a write that landed late still gets its audit entry and undo. Dashboard GM actions wait up to
  5 minutes without dropping the control channel.
- **No silent empty bridge.** Claude Desktop's server reads `MCP_CONTROL_HOST`, `MCP_CONTROL_PORT`
  and `MCP_NO_SPAWN`, and never starts a local backend for a bridge elsewhere.
- **CI on every branch**, plus an ARM job (the Pi is ARM). `npm run live:roundtrip` runs a scripted
  write and undo against the test server; `scripts/backup/backup-bridge-vault.ps1` makes weekly
  bridge-vault backups.

### Security

- **Bridge handlers are no longer in Foundry's `CONFIG.queries`.** Foundry relays queries from any
  user holding "Query Users" (Player by default) to the GM's client, so a player could call any bridge
  handler (including writes such as ownership changes) from the browser console. Handlers now live in a
  module-private table only the bridge connection dispatches from. The only `CONFIG.queries` entries
  left are GM-to-GM helpers on Foundry 14.352+ that check the sender is a GM.
- **`allowNonGmAccess` is off by default and no longer locked.**
- **Loopback by default.** The Foundry link (WebSocket 31415, WebRTC signaling 31416) and the co-GM
  dashboard listen on `127.0.0.1`. `FOUNDRY_LINK_HOST` / `DASHBOARD_HOST` open them to other
  interfaces; the dashboard refuses a non-loopback address without `GM_DASHBOARD_TOKEN`.
- **GM-only rolls stay GM-only on Foundry 14.** v14 renamed roll modes (`public`, `gm`, `blind`,
  `self`) and dnd5e 6 hands its roll mode on unmapped, so the old names fell back to the user's
  default (public): `roll-saving-throws` (whispered by default), `use-npc-activity` (which ignored
  `isPublic`) and private player roll buttons posted in public chat. The bridge now uses the running
  Foundry's own mode names. Also, whispered and blind damage rolls no longer appear as public
  `damage-roll` events in the `/player` feed.
- **The player view is built by projection, never by redaction.** Everything a player receives is
  copied from an allowlist or generated from a fixed template, using what players can see in
  Foundry: hidden tokens and their combatants never appear, a token whose name players cannot see
  is "Unknown creature", a scene shows its navigation name (else "Current scene"), enemies show
  only standard conditions and no HP numbers, GM-only rolls, GM changes, diagnostics and AI
  commentary never reach it. New endpoints `/api/player/state` and `/api/player/stream` always
  project, even when a GM token is presented; the player role on `/api/state` and `/api/stream`
  gets the same projection. The player page runs under a strict Content Security Policy.
- **Whisper guard**: "Post to chat" refuses text that names a dealt Tarokka card (a whisper's text
  reaches every player's browser); the GM page asks before posting anyway.
- **"Open in Foundry" links need a click and the GM token.** `GET /open?uuid=` only serves a static
  confirm page (it never calls the bridge, so link previews and scanners change nothing);
  `POST /api/open` opens the document on a GM's screen and takes the token from the `X-CoGM-Token`
  header only (never `?token=` or a cookie), requires `X-CoGM-Request: open`, refuses cross-site
  requests, checks the uuid and allows 10 opens per 10 s. The page runs under a strict CSP and is
  never framed.
- **The player page's CSP applies on every URL that reaches it** (before, `/player%2Ehtml` or
  `/x/../player.html` served it without the policy).
- **Host allowlist against DNS rebinding.** The dashboard answers only requests whose `Host` is
  `localhost`, `127.0.0.1`, `[::1]`, the specific `DASHBOARD_HOST`, or a name in the new
  `DASHBOARD_ALLOWED_HOSTS`; others get 421 `host-not-allowed`.

### Features

- **Guarded writes** (plan → confirm with diff → apply → undo), the one way new features change game
  state: tools `get-planned-change`, `apply-planned-change`, `list-recent-changes`, `undo-change`.
  Every feature has its own switch in the module settings (default off); applies are confirmed,
  conflict-checked (nothing is written if a document changed since the plan), logged to the GM feed
  and audited; undo refuses to overwrite later edits.
- **Bridge vault**: GM-only data kept on the backend host, outside Foundry world data (which every
  client receives). `FOUNDRY_AI_DATA_DIR`; backups with `npm run vault -- export|import`.
- **Persistent session event log** in the vault (`sessions/<date>.jsonl`), so the history survives a
  Foundry reload. `FOUNDRY_AI_EVENT_LOG=off` disables it.
- **`open-in-foundry`**: open a journal page, scene or actor on a GM's Foundry screen.
- **Dashboard**: the confirm dialog shows a planned change's diff; new Recent Changes pane with Undo.
- **Foundry v14 / dnd5e 6.0 adapter** (feature-detected), and 2014/2024 rules tags on actors and items
  the bridge writes (`get-character` shows them).

- **Tarokka (Curse of Strahd)**, off until you enable "AI Tool: Tarokka (writes)" in the module settings:
  deal a reading with the built-in roll or import the one dealt in the `tarokka-reading` module (the
  dealing GM is asked whether to offer it); the reading is kept GM-only in the bridge vault, previous
  readings are archived; link each card to a journal page, scene or actor (search helper, "Open" in
  Foundry); reveal a card by publishing only the text you write as a page players can read. Tools
  `get-tarokka-reading`, `plan-tarokka-import`, `suggest-tarokka-links`, `plan-tarokka-links`,
  `plan-tarokka-reveal`; dashboard 🃏 Tarokka drawer (card names hidden until "Show cards").
- **Pickers in the tool runner**: every tool parameter that names something (actor, token, scene,
  journal page, item, combatant, pack, plan, change, Tarokka card, ...) gets "Pick…", a filterable
  list of what exists now; typing still works. New read tool `list-ref-choices`. MCP clients get the
  schemas without the picker annotations.
- **Obsidian notes** (`npm run obsidian -- export [<worldId>] [--vault <dir>]`): a one-way, GM-only
  render of the bridge vault into an Obsidian vault under `Campaigns/<worldId>/AI Tool/`: one note
  per play session, the change history by month (from the new append-only `gm/audit-log.jsonl`),
  the current and archived Tarokka readings (cards in collapsed callouts) and a `Spread.canvas`,
  three Bases tables and `_status.md`. With `FOUNDRY_AI_OBSIDIAN_DIR` set, the backend re-renders a
  few seconds after each logged event, applied or undone change and session marker. A note you
  edit in Obsidian is never overwritten (listed in `_status.md` instead); notes the tool no longer
  produces go to the vault's `.trash/`; the campaign `Home.md` and `Prep/` are created once and
  never rewritten. Text from the game is written so the Templater plugin cannot run it.
- **Play sessions**: tools `mark-play-session` and `get-play-session` (they write only the bridge's
  own session log) and a Start/End session control in the dashboard header; session notes follow
  these markers, else a 3-hour gap. The dashboard links to the Obsidian notes (GM only;
  `OBSIDIAN_VAULT_NAME`, else the folder name of `FOUNDRY_AI_OBSIDIAN_DIR`).
- **Play log and stats**: the GM's client records what happens in play (HP, rolls,
  item use, rests, combat, scenes, users; `sessions/<date>.play.jsonl`, `FOUNDRY_AI_PLAY_LOG=off`
  disables it), and session notes, `AI Tool/Stats/` and the read tool `get-play-stats` summarise it.
  Damage and healing applied from a chat card's Apply button are credited to that roll exactly;
  other HP changes only to a roll from the last 10 s whose total fits (full, half, double, or cut
  short at 0 HP / max HP). The feed's damage events use the same rule; combat stats list every
  combatant.
- **Dice rolls in the feed with a breakdown**, e.g. "Wolf 1, Bite attack: 1d20 (15) +2 STR +2
  proficiency = 19". Players see public rolls without the target AC/DC and outcome (unless dnd5e's
  "challenge visibility" shows them to everyone) and under the name they know the roller by; the GM
  feed and session notes show the full line. Whispered, blind and self rolls are GM-only `gm-roll`
  events.
- **Handouts on the player page**, off until you enable "AI Tool: Handouts (writes)": reveal a
  journal page to players (it also becomes readable in Foundry, raised to Observer; its previous
  ownership is restored when you hide it again). The page must be in a journal players can open;
  secret sections, inline rolls, scripts and links to pages that are not revealed are removed
  before a player sees it. Tools `plan-page-reveal`, `list-revealed-pages`,
  `get-player-visibility`, `get-player-handouts`, `check-secret-terms`; the player page has a
  Handouts section.
- **A reveal copies a handout out of a GM-only journal.** When the page sits in a journal players
  cannot open (an imported adventure's chapter journals), `plan-page-reveal` copies it into a
  player journal "Handouts" (created on first use) instead of refusing; secret blocks, embeds and
  link targets are left out of the copy, and the source journal is never changed. Revealing the
  same page again updates the copy; hiding it deletes the copy. `copy: true` or `false` forces
  either way. One guarded plan, with undo.
- **Ready-made prompts in Claude Desktop** (the "+" menu of the server): `prep-next-session`,
  `rules-question`, `session-recap` (GM or players), `npc-improv`, `encounter-check`,
  `reveal-handout`. Each tells Claude which tools to use and never applies a change without the
  GM's confirmation.
- **Obsidian mirror of the Foundry world** (live-tested 2026-09-29; `docs/design/OBSIDIAN-PLAN.md` "As
  built", O4) (off until you turn it on with `plan-obsidian-mirror`
  and the switch "AI Tool: Obsidian mirror (writes)"; needs `FOUNDRY_AI_OBSIDIAN_DIR`): one note per
  PC, NPC, scene, journal (an index of its pages) and story item under
  `Campaigns/<world>/AI Tool/Foundry/`, kept up to date every 10 s (`FOUNDRY_AI_MIRROR_POLL_MS`);
  page text only for journals or journal folders you opt in, converted to Markdown with `@UUID`
  links rewritten to links between the notes (compendium links open in Foundry, GM secrets in a
  collapsed callout). Properties include `player_access` and `player_visible` (what players can
  open in Foundry; a GM aid, never used for the player page). A document renamed in Foundry keeps
  its note's file name (the new name becomes the title and an alias); a deleted one goes to the
  vault's `.trash/`; a note you edited is never overwritten and is listed in
  `AI Tool/Foundry/_status.md`. Six new Bases tables. Every note has an **Open in Foundry** link
  (`FOUNDRY_AI_OPEN_BASE`, default `http://localhost:3000`: the address you open the dashboard at).
  Tools `get-obsidian-mirror` and `plan-obsidian-mirror`; module query `getExportIndex` (GM client
  only, not callable by players).

### Fixes

- The dashboard found the Obsidian vault name only from a path in the host's own style: a Windows
  path on Linux (CI, the Orange Pi) broke it. Both separators work now.
- `scripts/live-read-sweep.mjs` defaulted to the live dashboard (port 3000); it now defaults to the
  test dashboard (3100).
- The backend no longer crashes when a control-channel client disconnects abruptly (ECONNRESET).
- `search-compendium` ignored a CR 0 filter.
- The co-GM dashboard answered malformed or oversized request bodies with Express's default error
  page, which showed the stack trace and local file paths to any caller; it now returns short JSON
  errors and logs the details server-side.
- Compendium copies with a custom name kept the source's prototype token name; the token is now named
  after the copy.
- `place-measured-template` / `delete-measured-template` work on Foundry 14 again: templates are
  Regions there (on the current level, always visible, not blocking movement), and `all` removes only
  the tool's own, never a region you drew.
- Foundry 14 and dnd5e 6 compatibility pass (M3): conditions go through dnd5e's own toggle (condition
  effects, exhaustion levels); effect changes, durations and images read the v14 shapes; scene
  backgrounds come from Scene Levels; new tokens, map notes and templates land on the current level;
  `set-scene-mood` changes darkness on a scene with the darkness lock on; NPCs are created in the
  dnd5e 6 shape (AC override, movement speeds, source); `use-item` passes its options the way dnd5e 4+
  reads them.
- Creature search: `hasSpells` and `hasLegendaryActions` were true for every creature; size filters
  accept `medium` and dnd5e's `med` alike; the creature list shows real sizes, CRs and types.
- A whisper whose targets could not be found, in a world with no GM user, was posted publicly; it now
  goes to the sender (or is refused).
- Journal pages last edited in the Markdown editor kept their old Markdown after an update.
- `get-module-manifest` lost authors and dependencies; weapon properties `rel` and `sil` gave a false
  warning; the "max actors per request" setting could not go above 10 without stopping the bridge;
  secret token disposition is shown as "secret".

### Removed

- **ComfyUI map generation and its tools.** The `generate-map`, `check-map-status` and `cancel-map-job`
  tools are gone (91 tools remain; `list-scenes` and `switch-scene` stay, now in the scene tools).
  The ComfyUI client and service, the job queue, the module's map-generation settings menu, status
  banners, scene import and its query handlers (`generate-map`, `check-map-status`, `cancel-map-job`,
  `upload-generated-map`), the `map-job` picker kind and the `axios` dependency are removed. The
  Windows installer no longer offers the ComfyUI component (GPU page, model downloads, 7-Zip and
  inetc plugins), and the D&D Battlemaps model notice is dropped from the license files.
  Stored `mapGenAutoStart` / `mapGenQuality` module settings are ignored. The `COMFYUI_*` environment
  variables and `FOUNDRY_DATA_PATH` do nothing now; `npm run setup-comfyui` is gone.

### Changed

- New GM guides in `docs/gm/` (getting started, the dashboard, asking Claude, before and after a
  session, never and only if, troubleshooting) and a player guide in `docs/player/`; the README
  describes the tool as it is now.
- The module now requires **Foundry 14** (manifest minimum raised from 13). Supported: Foundry 14 with
  dnd5e 6; dnd5e 5.3 data is still read, but live testing is on dnd5e 6.
- Docs reorganized by audience: `docs/gm/`, `docs/player/`, `docs/dev/`, `docs/reference/`, current
  plans in `docs/design/`, finished plans and logs in `docs/history/` (see `docs/README.md`).
  `CLAUDE.md` is shorter; its progress log moved to `docs/history/PROGRESS.md`.
- New: `docs/dev/PI-SETUP.md` with `scripts/pi/prepare-sd.ps1` and `scripts/pi/find-pi.ps1` for the
  Orange Pi 5 Pro (DietPi, first boot configured from Windows, SSH key access).

### Build / CI

- Foundry v9 typings replaced by hand-written v14 declarations (drops 200+ dev packages and both
  "critical" dev advisories). `npm audit`: 2 advisories in shipped code (`ip`, `werift`), 12 in total.
- Lint ratchet in CI (`npm run lint:ratchet`): warnings may only go down.
- CI runs on Node 22 and Node 24 (Foundry 14 requires Node 24, which the Orange Pi will run).
- `package-lock.json` has `resolved`/`integrity` for every registry package.
- Development: a local Foundry test environment (`scripts/test-env/*.ps1`, skills `foundry-test-env`,
  `foundry-ai-tool`, `foundry-core-ui`). The module reads its default bridge port from the manifest
  flag `flags.foundry-mcp-bridge.defaultServerPort` (released manifests have none);
  `FOUNDRY_WEBRTC_PORT` sets the WebRTC signaling port (default 31416).

### Upgrade notes

- Update the module and the bridge together: an older module does not report "Allow Write
  Operations", so a new bridge cannot enforce it on vault-only changes.
- Claude Desktop: re-run the installer, or copy the five entries from
  `claude_desktop_config.example.json`, to get the tool sets. An existing single `foundry-mcp`
  entry keeps serving all 91 tools. Put `env` settings (for example `FOUNDRY_AI_OBSIDIAN_DIR`) in
  every entry.
- Map generation is gone. A ComfyUI folder that an older Windows installer put next to the server
  stays on disk after upgrading; the uninstaller removes it, or delete it by hand.
- If your Foundry runs in a browser on **another machine** than the bridge, set
  `FOUNDRY_LINK_HOST=0.0.0.0` (the Docker image and compose template already do).
- If you exposed the dashboard on your network, set `DASHBOARD_HOST` and `GM_DASHBOARD_TOKEN`.
- Worlds that relied on the old locked-on `allowNonGmAccess` need it switched on again (or, better,
  an Assistant GM user for a headless client).
- `/api/state` for the player role now returns the player projection (`status`, `world`, `scene`,
  `combat`, `events`, `handouts`) instead of the redacted GM state. With `PLAYER_DASHBOARD_TOKEN`
  set, open `/player?token=...` once more after upgrading: the player page keeps its token under
  its own key now, apart from the GM page's.
- The dashboard has a new dependency, `htmlparser2` (10.x, runs on the bundled Node 20).
- If you open the dashboard under a hostname (a tunnel, a LAN name), add it to
  `DASHBOARD_ALLOWED_HOSTS` (comma-separated); otherwise it answers 421 `host-not-allowed`.
- For the Obsidian mirror's "Open in Foundry" links, set `FOUNDRY_AI_OPEN_BASE` on the bridge to the
  address you open the dashboard at when it is not `http://localhost:3000`. The bridge now also
  depends on `htmlparser2` (10.x).
- The enhanced creature index rebuilds itself once after upgrading (about 16 s for the core packs);
  the first creature search during that rebuild can time out. Try again a few seconds later.

## v0.18.0 (2026-06-17) — Roll-init for selected combatants

### Features

- **Roll initiative for selected combatants from the co-GM dashboard.** The combat selection bar gains
  a **Roll init** button: pick any combatants (click a row to toggle — non-contiguous selection like
  1, 3, 5 works with plain clicks, no modifier key needed) and roll _separate_ initiative for exactly
  those. Backed by a new optional `combatantIds` parameter on the `roll-initiative-for-npcs` tool,
  which rolls for a specific set and overrides `scope`. The existing scope buttons — **NPCs / All /
  Missing** — are unchanged.

### Build / CI

- Bumped the CI/release workflows from Node 20 to **Node 22** (build toolchain only; the shipped
  runtime still targets Node 18).

## v0.17.0 (2026-06-17) — Non-GM access + internal cleanup

Adds an opt-in for non-GM users to run the bridge, plus a large internal code-quality pass and the
fixes from a full code review. **Wire contracts are unchanged** — module id, ports, query prefix, and
the settings namespace are all the same, so existing installs update in place.

### Features

- **Allow non-GM users to run the bridge.** New `allowNonGmAccess` world setting: when enabled, any
  logged-in user (not just the Gamemaster) can start and use the bridge — both the connect/start gate
  and the per-query gate honor it. Shipped **locked on** (visible but greyed-out in the module config)
  for now. **Security note:** this turns any user's browser into an AI control surface; it's intended
  for single-user / personal worlds — keep the bridge GM-only before sharing a world publicly.

### Fixes

- **Tool-dispatch hardening.** The control-channel `call_tool` router is now a null-prototype map, so a
  tool name matching an inherited `Object.prototype` key (`toString`, `constructor`, …) can no longer
  slip past the "unknown tool" guard.
- **ComfyUI service start() races.** The process handle is snapshotted after the readiness probe (no
  more `pid` null-deref mis-reporting a brief start as a failure), and the status stays consistent on a
  failed start.

### Internal (no behavior change for existing GM installs)

- Large "trim the hedges" cleanup: removed the map-generation temp-file debug logging and other dead
  code; folded ~80 repetitive query handlers onto a single `withGmGate` wrapper (−800 lines in
  `queries.ts`); and decomposed `backend.ts` (1,479 → ~680 lines) by extracting a unit-tested
  `ComfyUIService` and a unit-tested table-driven tool router. **~1,200 net lines removed; ~1,957
  tests** across the four workspaces.

## v0.16.1 (2026-06-15) — Dependency-security patch

Patches the shipping network/runtime dependencies ahead of the Phase 6 remote-access work. **No behavior
changes for existing installs** — the Foundry module id and all wire contracts are unchanged.

### Security / dependency fixes

- **werift 0.17.7 → 0.23.0** (the WebRTC stack for the HTTPS/remote Foundry link) — clears the `uuid`
  bounds-check advisory. The only breaking dependency bump; **validated live** against a real Foundry
  world (Foundry 14, HTTPS) over the WebRTC DataChannel.
- **@modelcontextprotocol/sdk 1.7 → 1.29** (DNS-rebinding / ReDoS), **axios 1.6 → 1.18** (SSRF / ReDoS),
  **ws 8.14 → 8.21**, plus `body-parser`, `path-to-regexp`, and the dashboard's **express 4.19 → 4.22** —
  all in-range and behavior-preserving.
- Removed an unused `socket.io-client` dependency from the Foundry module.
- Production-only `npm audit`: **15 → 3** advisories (the remaining 3 are a single upstream-unpatched
  `ip` advisory inside the WebRTC ICE stack, with no fix available).

### Build / CI

- Bumped `actions/setup-node` to `20.19` across the release workflows (clears EBADENGINE; the shipped
  runtime still targets Node 18).

## v0.16.0 (2026-06-15) — First release as **Foundry AI Tool**

This is the first release under the project's new identity. **Foundry AI Tool** is an MCP server +
Foundry VTT module (plus an original co-GM dashboard) that gives AI models live access to a Foundry
game. It began as a fork of [adambdooley/foundry-vtt-mcp](https://github.com/adambdooley/foundry-vtt-mcp)
(MIT) and has since been detached into its own standalone project, trimmed to **Windows + D&D 5e**, and
reimplemented behind stable contracts. See [CREDITS.md](CREDITS.md) for upstream attribution.

### No breaking changes for existing installs

The Foundry module **id is unchanged** (`foundry-mcp-bridge`), as are the socket channel, settings
namespace, and query method names — so an existing install keeps working and upgrades in place. The
only thing that moved is the **home repository**: releases now come from
[Gnuminator/Foundry-VTT-MCP-Ai-Tool](https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool), not the
old `Gnuminator/Foundry-VTT-MCP` fork. To receive updates from the new repo, reinstall once from the new
manifest — see **Migrating from the old repo** below.

### New identity & project structure

- Renamed to **Foundry AI Tool**; standalone repository (no longer a GitHub fork), clean history, new
  README/CREDITS/LICENSE attribution.
- npm scope is now `@gnuminator/*` (`@gnuminator/shared`, `@gnuminator/mcp-server`,
  `@gnuminator/foundry-module`, `@gnuminator/cogm-dashboard`).
- Authored `docs/dev/ARCHITECTURE.md` describing the system from first principles (the MCP tool surface, the
  Foundry-link socket bridge, the JSON-lines control channel, the D&D 5e system adapter, the job queue,
  GM-gating, and the standalone co-GM dashboard).

### Scope trim — Windows + D&D 5e only

- **Removed non-D&D system adapters** — PF2e, DSA5 (Das Schwarze Auge 5), WFRP4e, and Cosmere RPG, along
  with their system-specific tools (e.g. the DSA5 archetype character creator) and registry
  registrations. The **D&D 5e** adapter remains cleanly behind the system-registry abstraction.
- **Removed macOS support** (Windows-targeted: NSIS installer + standalone server ZIP).

### Reimplementation behind stable contracts

- Reimplemented the `shared` types/schemas/constants and codified both wire protocols
  (control-channel + Foundry-link frames) in `shared/src/protocol.ts`, with the frozen wire identifiers
  preserved byte-for-byte and a parity/contract-guard test suite wired into CI.
- Migrated the control-channel endpoints (dashboard client, stdio wrapper, backend control server) onto
  the shared protocol contract; deduped the WebRTC chunking constants to a single canonical source.
- Shrank and cleaned the Foundry module's `data-access` layer (stripped all non-D&D remnants + dead
  code).
- Brought the MCP tool layer and the D&D 5e adapter under comprehensive test coverage — **1078 tests
  total** (mcp-server 1017, shared 49, foundry-module 12) — as a parity net.

### Co-GM dashboard

- The original co-GM control surface (live session feed + GM control panel: combat panel, generic tool
  runner, backend proxy, confirm-gated writes) ships as `packages/cogm-dashboard` — original work, not
  derived from upstream.

### Tooling

- Single canonical release workflow (`build-complete-release.yml`): Windows NSIS installer + standalone
  MCP server ZIP + Foundry module ZIP + GitHub Release + Foundry package-registry update, on tag push.
- CI runs build + the three unit suites + schema smoke test + manifest validation on every push.

### Migrating from the old repo

If you have a previous version installed from `Gnuminator/Foundry-VTT-MCP`, your module keeps working —
but Foundry checks the **old** repo for updates, because that URL is baked into the installed manifest.
To switch to the new repo so future updates come from here, see
[docs/history/MIGRATION.md](docs/history/MIGRATION.md) for the one-time reinstall steps. No data migration is required.

---

## Historical releases (pre-detach upstream lineage)

> ⚠️ The entries below predate the detach, the rename to **Foundry AI Tool**, and the **D&D 5e-only**
> trim. They describe the upstream-derived fork and reference systems that have since been **removed**
> (PF2e, DSA5, WFRP4e, Cosmere RPG) and macOS support that is no longer included. They are kept for
> historical lineage only — see the v0.16.0 entry above for what the current release actually contains.

## v0.8.2 (2026-06-07)

### New Features

- **D&D 5e NPC Creation Suite** (PR #41 by @LManfre)
  - `dnd5e-create-npc` — build a full NPC stat block from scratch (abilities, saves, skills, senses, AC/HP, CR)
  - `dnd5e-add-feature` — one tool with modes: `passive`, `save`, `attack`, `attack-with-save`, `aura`, `spellcasting`, `spells`
  - `dnd5e-add-features-from-compendium` — bulk-import features/spells from compendium packs
  - Targets the dnd5e activities data model (4.x/5.x)

- **WFRP4e (Warhammer Fantasy Roleplay 4e) System Support** (PR #53 by @nyoung)
  - Character extraction: 10 characteristics, wounds, fate/fortune, resilience/resolve, corruption, career/species/class, skills, and arcane/divine spellcasting
  - `get-character` / `list-characters` / `search-character-items` now work on WFRP4e worlds

### Fixes

- **macOS installer** (PR #54): the Claude Desktop config is now merged rather than overwritten, preserving any other configured MCP servers; more robust logged-in-user detection; postinstall scripts no longer abort on a non-critical failure; additional Foundry data-dir locations probed
- **Node 26 install failure** (Issue #51, reported by @frankyh75): removed the unused `better-sqlite3` dependency, which failed to build against Node 26's V8 ABI

---

## v0.6.2 (2025-12-03)

### New Features

- **Spellcasting Data Extraction** (Issue #14)
  - `get-character` now returns full spellcasting entries with spell lists
  - PF2e: Spellcasting entries with traditions, DC, attack, slots, prepared/expended status
  - D&D 5e: Class-based spellcasting with spell slots and prepared spells
  - DSA5: Zauber (spells), Liturgien, Zeremonien, Rituale with AsP/KaP tracking
  - **Spell Targeting Info**: Each spell now includes `range`, `target`, and `area` fields
    - D&D 5e: Range (Self/Touch/60 ft), target type (1 creature/self/area), area template
    - PF2e: Range, descriptive target, area type (emanation/cone/burst)
    - DSA5: Reichweite, Zielkategorie, Wirkungsbereich

- **Use Item Tool** (`use-item`)
  - Cast spells, use abilities, activate features, consume items
  - Works across systems: D&D 5e, PF2e, DSA5
  - Supports spell upcasting (D&D 5e)
  - Proper resource consumption (spell slots, charges, consumables)
  - GM-only with character targeting
  - **Target Selection**: Specify targets by name or use `["self"]` to target caster
    - Example: "Have Clark cast Magic Missile on the Goblin"
    - Example: "Have Vitch use a healing potion on himself"
    - Targets set via Foundry's targeting system before item use

- **Search Character Items Tool** (`search-character-items`)
  - Token-efficient item search within a character's inventory
  - Filter by type (weapon, spell, feat, equipment, etc.)
  - Filter by category (items, spells, features, all)
  - Text search across item names and descriptions
  - Returns compact results without full descriptions

---

## v0.6.1 (2025-12-03)

### New Features

- **DSA5 System Support** (PR #12 by @frankyh75)
  - Full SystemAdapter implementation for Das Schwarze Auge 5
  - Supports all 8 Eigenschaften (MU/KL/IN/CH/FF/GE/KO/KK)
  - LeP, AsP, KaP resource tracking
  - DSA5-specific filters: level, species, culture, size, hasSpells
  - DSA5IndexBuilder for creature compendium indexing
  - DSA5 character creation from archetypes

- **Token Manipulation Tools** (PR #13)
  - `move-token` - Move tokens with optional animation
  - `update-token` - Update visibility, disposition, size, rotation, elevation
  - `delete-tokens` - Bulk token deletion
  - `get-token-details` - Detailed token info with linked actor data
  - `toggle-token-condition` - Apply/remove status effects (prone, poisoned, etc.)
  - `get-available-conditions` - List system-specific status effects

- **Character API Optimization** (PR #9)
  - Lazy-loading: `get-character` now returns minimal item metadata (no descriptions)
  - New `get-character-entity` tool for on-demand full entity details
  - Removed 20-item limit - now returns ALL items
  - ~37% token reduction per character
  - PF2e: traits, rarity, level, actionType
  - D&D 5e: attunement status

### Improvements

- **Documentation** (PR #8)
  - Clarified search-compendium limitations (name-only search, heuristic filters)
  - Directed users to list-creatures-by-criteria for accurate filtering

---

## v0.4.17 (2025-09-09)

- Wrapper/backend architecture: convert MCP entry to a thin stdio wrapper that proxies to a singleton backend over `127.0.0.1:31414`.
- Backend singleton + lock: backend binds Foundry connector on `31415` and creates `%TEMP%\foundry-mcp-backend.lock`.
- Startup race fix: resolves Claude Desktop duplicate-start race by keeping wrappers alive and ensuring only one backend owns ports.
- Runtime stability: backend now bundled (`dist/backend.bundle.cjs`) and preferred by wrapper for reliable startup in installer environments.
- Shared package now emits JS + d.ts, ensuring runtime availability for both dev and installer.
- Logging: wrapper writes to `%TEMP%\foundry-mcp-server\wrapper.log`; backend logs to `%TEMP%\foundry-mcp-server\mcp-server.log`.
- Installer: enhanced staging to include full server `dist`, bundled wrapper `index.cjs`, bundled backend, and `node_modules/@foundry-mcp/shared`.
- Build scripts: added root convenience scripts (`build:release`, `bundle:server`, `installer:stage`); NSIS script accepts `--skip-download` and `--skip-nsis` for staging-only runs.

Notes

- No changes needed for CI; existing workflows continue to build bundles and the installer.
- Foundry MCP Bridge port remains `31415`. Control channel is `31414` (internal wrapper↔backend only).
