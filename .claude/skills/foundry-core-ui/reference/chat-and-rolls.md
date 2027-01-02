# Chat and Rolls

Scope: the chat log and chat input, message visibility modes (the old "roll modes"), chat
commands, dice formulas and modifiers, inline rolls, the message context menu, export and
clear, speaker selection, dice configuration and manual dice, and dnd5e chat cards at a
summary level.

## How to reach it

- **Chat Messages** - the sidebar tab button (speech-bubbles icon, `fa-comments`) that opens
  the chat log. Path: right edge of the screen > sidebar tab strip > first button. GM and
  players. Reversible (UI only). The tooltip and accessible name come from the ChatMessage
  plural label, not from "Chat Log".
- Left-click the tab: makes chat the active tab and expands the sidebar if it was collapsed.
- Right-click the tab: opens the chat log as a separate window (the popout, element id
  `chat-popout`, window title **Chat Log**). The chat input moves into the popout while it is
  open.
- **Focus Chat** keybinding (default Shift+C): activates the chat tab, expands the sidebar and
  focuses the input. Works only when keyboard focus is not in a text field.
- **Expand** / **Collapse** - the caret button at the bottom of the sidebar tab strip. It
  toggles the sidebar. With the sidebar collapsed, the chat input still exists, but it floats
  over the bottom-right of the canvas (see "Chat input").
- Gotcha: the sidebar starts collapsed on a fresh page load in v14 (the source never adds the
  expanded class on first render), so the first thing a test sees is the floating input, not
  the sidebar log.

## Chat log

- **Chat Log** - the scrolling list of messages in the chat tab (`#chat .chat-scroll >
ol.chat-log`). GM and players. Each message is an `li.chat-message.message` with a
  `data-message-id`. Extra CSS classes mark it as `whisper`, `blind`, `ic` or `emote`.
- Message header: the sender name (token or actor alias, or the user name for out-of-character
  messages), a relative timestamp ("time since", refreshed every 15 s), and for text whispers a
  **To**: line listing the recipients. The **To** line is not shown on private rolls. dnd5e
  replaces the header with an avatar plus the name and moves the **To** text under the name.
- Out-of-character messages get a left border in the author's user colour.
- Lazy loading: the log renders the newest 100 messages. Older ones load in batches of 100
  only when you scroll to the top, so they are not in the DOM before that.
- **Jump to Bottom** - a down-arrow button just above the input. It appears only when the log
  is scrolled up. GM and players. UI only.
- Roll messages (core): click the roll area (`.dice-roll`) to expand or collapse the per-die
  breakdown. Under dnd5e, clicking a roll toggles the same expanded state or opens a
  breakdown popover.
- Hidden content: other users can still see a gm, blind or self roll message, but it shows as
  **{user} privately rolled some dice** with the result hidden. Whispered text messages are
  invisible to anyone who is not a recipient, the GM included, unless the GM is a recipient.

## Chat input

- **Chat** - the accessible name of the message input (`prose-mirror#chat-message`, class
  `chat-input`). Its placeholder, **Enter message**, is drawn by CSS, so an accessibility-tree
  search will not find it; search for the name **Chat** or use the selector. GM and players.
- Where it lives, which depends on UI state:
  - Sidebar expanded with chat as the active tab: inside the chat tab at the bottom
    (`#chat .chat-form`).
  - Chat popout open: inside the popout window.
  - Otherwise (sidebar collapsed, or another tab active): floating over the canvas at bottom
    right, inside `#chat-notifications`, with the mode buttons stacked vertically. It also
    stays embedded in the sidebar when **Chat Notifications** is set to **Notification Pip**
    or the window is too narrow.
- Keys: Enter sends; Shift+Enter adds a new line; ArrowUp and ArrowDown step through your last
  16 sent messages, but only when the input is empty.
- Formatting menu: a ProseMirror toolbar. In the floating position it is hidden until the input
  has focus. **Source HTML** (code icon) opens an HTML editor dialog with **Send Message** and
  **Save Changes** buttons.
- Gotcha for automation: the editable node is a `contenteditable` div
  (`#chat-message .editor-content`). Click it before typing. Setting `.value` on the wrapper
  does not send anything. An error during sending (bad command, bad formula) shows as a red
  notification, and the text stays in the input.

## Message visibility modes (formerly roll modes)

The selector is `#message-modes`: five icon buttons next to the input, in the chat tab's
bottom bar or stacked beside the floating input. The active button has
`aria-pressed="true"`. The value is stored per browser (`core.messageMode`, client scope), not
in the world. Default: `public`. `core.rollMode` and `CONFIG.Dice.rollModes` are deprecated
until v16. The mode applies to plain chat text as well as rolls: in **Private to
Gamemasters**, **Blind to Gamemasters** or **Self Only**, an ordinary typed message is
whispered.

- **Public as User** (`public`, globe icon) - everyone sees the message; plain text posts
  out-of-character under your user name. GM and players. Reversible (click another mode).
- **Private to Gamemasters** (`gm`, user-secret icon) - whispered to all GMs and visible to
  the sender.
- **Blind to Gamemasters** (`blind`, eye-slash icon) - whispered to the GMs with the blind flag
  set: a player who sends it cannot see their own result. Manual dice entry is never offered for
  blind rolls.
- **Self Only** (`self`, user icon) - whispered to the sender only.
- **Public as Character** (`ic`, hat-wizard icon) - new in v14. Plain text posts in-character
  as the current speaker, with a chat bubble over the token. Rolls sent in this mode are
  treated as public. It needs a speaker (a controlled token or an assigned character).
  Otherwise sending plain text fails with **You cannot chat in-character without an identified
  speaker** (an unlocalized error). A bug where nearly every post became a bubble (#14607) was
  fixed in 14.366.
- Gotcha: the mode persists across reloads in that browser. A mode left on **Self Only** or
  **Blind to Gamemasters** makes later test messages look missing. Reset to **Public as User**
  at the end.
- dnd5e roll dialogs have their own **Roll Mode** select. It offers the four non-IC modes and
  defaults to the chat mode, with IC mapped to public.

## Chat commands

Commands are matched at the start of the message and need a space after the command word.
An unknown `/word` fails with **{command} is not a valid chat message command.** The patterns
live in `foundry.applications.sidebar.tabs.ChatLog.CHAT_COMMANDS`.

Dice commands (a formula, then optional `# flavor text`; each extra line that starts with the
same command, e.g. `/r 1d20` then `/r 1d6` on the next line, adds another roll to the same
message):

- `/r` or `/roll` - roll using the active mode.
- `/gmr` or `/gmroll` - always **Private to Gamemasters**.
- `/br`, `/broll`, `/blindr`, `/blindroll` - always **Blind to Gamemasters**, with no manual
  prompt.
- `/sr`, `/sroll`, `/selfr`, `/selfroll` - always **Self Only**.
- `/pr`, `/proll`, `/publicr`, `/publicroll` - always public.
- Roll data: formulas can use `@path` values from the speaker's actor, or else from the user's
  assigned character (for example `@abilities.dex.mod` in dnd5e). A path that is missing
  silently becomes 0.

Speech and whisper commands:

- `/ooc text` - out-of-character and always public (no speaker, user-colour border).
- `/ic text` - in-character as the current speaker. Fails without a speaker (see above).
- `/em text`, `/emote text`, `/me text` - an emote, shown as "<speaker name> text" with a chat
  bubble. Needs a speaker.
- `/w name text` or `/whisper name text` - private message. For several recipients or names
  with spaces, use brackets: `/w [Name One, Name Two] text`. A target can be a user name, the
  name of a user's assigned character, `gm` or `dm` (all GMs), or `players` (all non-GM
  users). Unknown names fail with **No target users exist for this whisper. Check your
  spelling or try "/w [User Name]" instead.**
- `/gm text` - whisper to all GMs.
- `/players text` - whisper to all players.
- `/reply text` - reply to the group from the last whisper you received.
- Permission: whispering to non-GM users needs **Whisper Private Messages** (default role:
  Player). Without it: **You do not have permission to send whispered chat messages to other
  users.**
- `/m name` or `/macro name [key=value ...]` - runs a macro by name or hotbar slot number and
  posts no message. It can run arbitrary code; avoid it in testing.

dnd5e adds these commands through its `chatMessage` hook (matched on the whole message):

- `/check`, `/skill`, `/tool`, `/save`, `/concentration` - roll for the controlled tokens, or
  for the user's assigned character if none is controlled. Examples: `/save dex 15`,
  `/check acrobatics 12`. With no actor, a warning shows: **No selected or assigned actor could
  be found to execute this roll.** Adding `request` posts a roll-request card instead.
- `/attack +5`, `/damage 2d6 fire`, `/heal 2d4+2` (also `/healing`) - roll attack, damage or
  healing.
- `/award ...` - awards XP or currency to actors. It writes world data; avoid it.

## Dice syntax basics

- `NdF` - N dice with F faces, e.g. `3d6` or `1d20`. The dice terms are `d` (die), `dc`
  (coin), and `dF` (Fate/Fudge). `d%` is not valid in v14 because `%` is the modulo operator;
  use `1d100`.
- Arithmetic: `+ - * / %`, with parentheses for grouping, e.g. `(1d8+4)*2`.
- Nested dice: `1d(1d20)`.
- Pools: `{4d6, 3d8}kh` keeps the highest pool result.
- Functions: any `Math` function, e.g. `floor(1d12/3)`, `max(1d20, 10)`.
- Per-term flavor: `2d6[slashing]+1d8[fire]`.
- Message flavor: `/r 1d20 # Perception`.
- Check a formula without rolling: `Roll.validate("4d6kh3")` returns true or false.

## Dice modifiers

Modifiers go straight after the die term, with no space. Comparisons use `=`, `<`, `<=`, `>`,
`>=`. With no comparison, the target is the die's maximum (for explode) or 1 (for reroll).

- `r` - reroll once when the result matches (default: 1). `1d20r1`, `1d20r<3`.
- `rr` - keep rerolling while it matches. `1d20rr<3`.
- `x` - explode: roll again on a match, recursively. `5d10x`, `5d10x>=9`. A number before the
  comparison caps the explosions: `6d10x5=10`.
- `xo` - explode at most once per original die. `6d10xo10`.
- `k` or `kh` - keep the highest (default 1); `kl` - keep the lowest. `4d6kh3`, `2d20kl`.
- `d` or `dl` - drop the lowest (default 1); `dh` - drop the highest. `4d6d1`, `3d6dh`.
- `min` and `max` - clamp each result. `4d10min2`, `4d10max8`.
- `cs` - count successes (default: the maximum face). `10d20cs>10`.
- `cf` - count failures (default: 1). `6d6cf<3`.
- `df` - deduct failures from the success count. `5d10cs>=6df=1`.
- `sf` - subtract the values of failed dice. `3d6sf<3`.
- `ms` - margin of success: the total minus the target. `3d6ms>=10`.
- `even` and `odd` - count even or odd results. `6d6even`.
- `c` on coins - call heads (1) or tails (0). `1dcc1`.
- dnd5e advantage in chat: `2d20kh + 5` (disadvantage: `2d20kl`).

## Inline rolls

- `[[formula]]` - an immediate roll. It is rolled once when the message is created and shown as
  a result chip with the formula as its tooltip. Click the chip to expand or collapse the dice.
  It never prompts for manual dice.
- `[[/r formula]]` (and `[[/gmr ...]]`, `[[/br ...]]`, `[[/sr ...]]`, `[[/pr ...]]`) - a
  deferred roll. It shows as a button with a d20 icon. Each click posts a new roll message in
  that command's mode, or in the active mode for `/r`. The roll data comes from the sheet the
  button is in, if any, otherwise from the current speaker.
- `[[...]]{Label}` - replaces the text shown on either kind. `# flavor` inside a deferred roll
  becomes the flavor of the posted message.
- A formula ending in `]` (a flavor tag) needs three closing brackets: `[[1d6[fire]]]`.
- dnd5e enrichers in chat or journal text: `[[/check dex 15]]`, `[[/save wis 13]]`,
  `[[/damage 2d6 fire]]`, `[[/attack +5]]`, `[[/item Name]]`, `[[/award ...]]`,
  `[[lookup @name]]`, and `&Reference[prone]`. They render as clickable links.
- Gotcha: inline rolls are enriched when the message is saved (immediate results are fixed at
  that moment). Clicking a deferred inline roll creates a world document each time.

## Message controls and context menu

Open the menu by right-clicking a message. Under dnd5e you can also left-click the
vertical-ellipsis button, **Additional Controls**, in the message header. The menu renders as
`#context-menu` with `li.context-item` entries. Entries show only when they apply.

- **Pop Out Message** - opens the message in its own small window (`.chat-popout`). Needs the
  `core.canPopout` flag, which dnd5e sets on every message it creates. GM and players.
  Reversible (close the window).
- **Reveal To Everyone** - makes a whispered or blind message public by clearing the recipients
  and the blind flag. Shown to the GM or the author, only when they can see the content (so a
  player cannot reveal their own blind roll). Changes world data. Undo with **Make Private**,
  which does not restore the original recipient list.
- **Make Private** - whispers a public message to all GMs. Same visibility rule. Changes world
  data. Undo with **Reveal To Everyone**.
- **Delete** - deletes that one message at once, with no confirmation. Shown to the GM and to
  the author (the owner). Not reversible.
- Trash icon in the message header (**Delete**) - the same action. Core shows it only to GMs,
  and dnd5e also removes it for non-GMs. No confirmation. Not reversible.
- dnd5e entries on roll messages when at least one token is controlled: **Apply As Damage**,
  **Apply As Healing**, **Apply As Temporary HP**, **Apply Double As Damage**, **Apply Half As
  Damage**. These apply the roll total to the actors of the controlled tokens (not the
  targets), taking resistances into account. They change actor HP (world data); to undo, apply
  the opposite entry or edit HP.
- dnd5e attack-roll entries: **Select Hit Targets** and **Select Missed Targets**, which change
  the token selection only. Usage-card entries: **Select All Outcomes**, **Select Successes**,
  **Select Failures**.
- Secret blocks inside a message: toggling reveal on one saves the message content (world
  data).

## Speaker selection (token vs user)

v14 core has no speaker dropdown. The speaker is picked for each message, in this order:

1. The first token you control on the viewed scene: its name becomes the alias, and its actor
   provides the roll data.
2. Otherwise, your assigned character (set in **User Configuration**): its active token on the
   scene if it has one, else the actor.
3. Otherwise, your user name.

- To change speaker: click a token on the canvas to control it. Click empty canvas to release
  it and fall back to your character or user. GM and players (players only for tokens they
  own). UI state only.
- Out-of-character messages (`/ooc`, and plain text in the non-IC modes) always show the user
  name, whatever token is controlled.
- In-character messages (`/ic`, emotes, **Public as Character**) need a speaker and show a chat
  bubble over the token when **Enable Chat Bubbles** is on.
- Check the current speaker without posting: `ChatMessage.implementation.getSpeaker()`.

## Export, clear, popout and notifications

- **Export Chat Log** (floppy-disk icon) - downloads every message as plain text
  (`fvtt-log-<date>.txt`) through the browser. GM only. Visible only when the input is embedded
  (sidebar chat tab or popout), not in the floating position. Changes nothing in the world, but
  it is a file download: ask the user before clicking.
- **Clear Chat Log** (trash icon) - opens a dialog titled **Flush Chat Log**:
  **Are You Sure?** **All messages within the chat log will be permanently deleted.** with
  **Yes** and **No**. **No** is the default button (Enter picks **No**). **Yes** deletes every
  message and cannot be undone. GM only. Same visibility rule as Export.
- Chat popout - right-click the **Chat Messages** tab. A window titled **Chat Log** opens with
  its own log and the input. Close it with the window's close button. UI only.
- Notification cards - when the chat tab is not visible, new messages also appear as floating
  cards over the canvas (`#chat-notifications`). They fade after about 5 s; hovering pauses
  them. **Dismiss** (x) closes one early. Gotcha: while a card is showing, the same message
  exists twice in the DOM (log plus card), so scope selectors to `#chat` or
  `#chat-notifications`.
- Notification pip - a dot on the chat tab. It is used instead of cards when **Chat
  Notifications** is set to **Notification Pip**, or when there is no room for cards.

## Dice configuration and manual dice (v12+, extended in v14)

- **Dice** - path: Sidebar > **Settings** tab > **Game Settings** > **Core** category > row
  **Dice** > button **Dice**. It opens the **Dice Configuration** window. GM and players (not
  restricted). Stored per browser (client scope). Reversible.
- **Default Method** - a select whose blank option is **Foundry VTT Digital Roll**. Choices:
  **Digital Roll (Mersenne Twister)** and **Manual Input**. Modules can add more (e.g. Bluetooth
  dice).
- Per-die rows **d4**, **d6**, **d8**, **d10**, **d12**, **d20**, **d100** - each a select whose
  blank option is **Use Default**. Save with **Save Changes**.
- **Manual Input** is offered only to users with **Make Manual Rolls** (default role: Trusted
  Player; GMs have it). The default Player role does not see it.
- Manual flow: a roll that uses a manual die opens the **Roll Resolution** window. It shows the
  formula and one number box per die, with a **Submit Rolls** button. Boxes left empty are
  filled with digital results. Closing the window also finishes the roll digitally. Extra dice
  from rerolls or explosions show up as new rows, each with its own **Submit Roll** arrow
  button.
- No prompt: blind rolls, immediate inline rolls `[[...]]`, and minimized or maximized rolls.
- Gotcha: while **Manual Input** is active, every roll in that browser (sheet rolls included)
  waits on the resolver window, which can stall an automated run. Always set the method back to
  the blank default when finished.

## Related settings

Core, in Sidebar > **Settings** > **Game Settings** > **Core**:

- **Enable Chat Bubbles** - checkbox; shows bubbles over tokens for in-character messages and
  emotes. Per browser. Reversible.
- **Pan to Token Speaker** - checkbox; pans the camera to a token when it shows a bubble. Per
  browser. Reversible.
- **User Interface** button (the row is titled **User Interface Configuration**) >
  **Chat Background**: draws the log on a solid background. Same window > **Chat
  Notifications**: **Chat Cards** or **Notification Pip**. Per browser. Reversible.

The dnd5e chat settings (**Summary Chat Cards**, **Collapse Item Cards in Chat**, **Collapse
Trays in Chat**, **Chat Log Theme**, **Allow Player Damage Application**, **Configure
Visibility**) are in `dnd5e-settings.md`.

## dnd5e chat cards and roll dialogs (summary)

- Usage card (message type `usage`) - posted when an item or activity is used. The header shows
  the item image and name; clicking the header toggles the description, and clicking the image
  opens the item. Below that: property pills, a recorded-targets row, and icon-only action
  buttons named by tooltip, such as **Attack**, **Damage**, a save button like
  **DC 13 Dexterity Saving Throw**, **Place Measured Template**, **Consume Resource** and
  **Refund Resource**. Clicking a roll button opens a roll dialog.
- Roll dialog - a d20 roll has **Advantage**, **Normal** and **Disadvantage** buttons; a damage
  roll has **Critical Hit** and **Normal** (or **Roll**). The **Configuration** section has a
  **Roll Mode** select; each formula has a **Situational Bonus?** field. Holding Shift skips the
  dialog (normal roll), Alt rolls with advantage, Ctrl with disadvantage.
- Attack card (type `attack`) - the d20 total plus target pills. Hit/miss and AC are shown to
  players according to **Attack Result Visibility**; GMs always see them.
- Damage card (type `damage`) - total, a breakdown popover on click, and a tray headed
  **Apply** (GM, or players when **Allow Player Damage Application** is on). The tray has a
  target-source toggle (**Targeted** or **Selected**; disabled when nothing was targeted at roll
  time), multiplier buttons -1, 0, 1/4, 1/2, 1, 2, per-target pills, and an **Apply** button.
  **Apply** changes the HP of owned target tokens (world data). With no targets it shows
  **No Targets**.
- Save and check cards (types `save`, `check`) - the result against the DC, if one was set. DCs
  and success highlighting follow **Challenge Visibility** for players.
- Request/prompt card (type `prompt`) - from `/save dex 15 request` or a `request` enricher.
  Players click the buttons to roll for their own characters.
- Effect tray (`effect-application`) on usage cards - applies an item's effects to targets
  (world data).

## Driving it from automation

Read-only console checks (none of these create, update or delete documents):

```js
// Sidebar and chat UI state (v14: there is no ui.sidebar.activeTab)
ui.sidebar.expanded; // true when the sidebar is open
ui.sidebar.tabGroups.primary; // "chat" when the chat tab is active
ui.chat.active; // same, as a boolean
!!ui.chat.popout?.rendered; // chat popout open?
document.getElementById('chat-message')?.closest('#chat-notifications') ? 'floating' : 'embedded';
ui.chat.isAtBottom;

// Message mode
game.settings.get('core', 'messageMode'); // "public" | "gm" | "blind" | "self" | "ic"
document.querySelector('#message-modes [aria-pressed="true"]')?.dataset.mode;
Object.keys(CONFIG.ChatMessage.modes);

// Commands: parse without sending (returns [commandKey, match, fn])
Object.keys(foundry.applications.sidebar.tabs.ChatLog.CHAT_COMMANDS);
foundry.applications.sidebar.tabs.ChatLog.parse('/gmr 1d20')[0]; // "gmroll"
foundry.applications.sidebar.tabs.ChatLog.parse('/foo')[0]; // "invalid"

// Last message and its visibility
const m = game.messages.contents.at(-1);
({
  id: m?.id,
  alias: m?.alias,
  whisper: m?.whisper,
  blind: m?.blind,
  style: m?.style,
  rolls: m?.rolls.map(r => `${r.formula}=${r.total}`),
  type: m?.type,
  canPopout: m?.getFlag('core', 'canPopout'),
});
game.messages.size;

// Speaker and whisper targets
ChatMessage.implementation.getSpeaker();
canvas.tokens?.controlled.map(t => t.name);
game.user.character?.name;
ChatMessage.getWhisperRecipients('gm').map(u => u.name);

// Dice
Roll.validate('4d6kh3');
game.settings.get('core', 'diceConfiguration'); // {} means all defaults
game.user.can('MANUAL_ROLLS');
game.user.can('MESSAGE_WHISPER');
// Evaluates in memory only, posts nothing:
(await new Roll('2d6+3').evaluate({ allowInteractive: false })).total;

// Open windows and context menu
[...foundry.applications.instances.values()].map(a => `${a.constructor.name}#${a.id}`);
[...document.querySelectorAll('#context-menu .context-item')].map(e => e.textContent.trim());

// Settings
game.settings.get('core', 'uiConfig').chatNotifications; // "cards" | "pip"
game.settings.get('core', 'chatBubbles');
game.settings.get('dnd5e', 'allowPlayerDamageTray');
game.settings.get('dnd5e', 'attackRollVisibility');
game.settings.get('dnd5e', 'challengeVisibility');
```

Stable selectors and accessible names for an accessibility-tree search:

| Element                 | Accessible name / text                                                                                           | Selector                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Chat tab button         | **Chat Messages**                                                                                                | `#sidebar-tabs [data-tab="chat"]`                                 |
| Sidebar toggle          | **Expand** / **Collapse**                                                                                        | `#sidebar-tabs [data-action="toggleState"]`                       |
| Chat input              | **Chat**                                                                                                         | `#chat-message .editor-content`                                   |
| Mode buttons            | **Public as User**, **Private to Gamemasters**, **Blind to Gamemasters**, **Self Only**, **Public as Character** | `#message-modes button[data-mode="public"]` (gm, blind, self, ic) |
| Export (GM)             | **Export Chat Log**                                                                                              | `#chat-controls [data-action="export"]`                           |
| Clear (GM)              | **Clear Chat Log**                                                                                               | `#chat-controls [data-action="flush"]`                            |
| Jump to bottom          | **Jump to Bottom**                                                                                               | `.chat-form .jump-to-bottom`                                      |
| Message                 | (sender name)                                                                                                    | `#chat li.message[data-message-id]`                               |
| Message delete (GM)     | **Delete**                                                                                                       | `li.message .message-delete`                                      |
| dnd5e menu button       | **Additional Controls**                                                                                          | `li.message .chat-control[data-context-menu]`                     |
| Context menu            | entry text                                                                                                       | `#context-menu .context-item`                                     |
| Notification card close | **Dismiss**                                                                                                      | `#chat-notifications .message-dismiss`                            |
| Clear confirm           | **Flush Chat Log**, **Yes**, **No**                                                                              | dialog buttons `[data-action="yes"]`, `[data-action="no"]`        |
| Dice settings           | **Dice Configuration**, **Default Method**, **Save Changes**                                                     | `#dice-config`                                                    |
| Manual roll window      | **Roll Resolution**, **Submit Rolls**                                                                            | `.roll-resolver`                                                  |
| Chat popout             | **Chat Log**                                                                                                     | `#chat-popout`                                                    |

Driving gotchas:

- Check where the input is (floating or embedded) before looking for the GM buttons; they
  exist only when it is embedded.
- Type into the contenteditable, then press Enter. Wait for `game.messages.size` to go up
  instead of sleeping.
- The context menu appears on `contextmenu` (right-click). Some drivers need the pointer
  inside the message's `li`, not on the roll button.
- Commands only match at the very start of the message. A leading space or an empty first
  paragraph turns the command into plain text.

## Safety in the test world

- **Delete** and the trash icon remove a message with no confirmation; **Clear Chat Log** then
  **Yes** removes every message. Neither can be undone.
- dnd5e **Apply As ...**, the damage-tray **Apply**, effect trays, **Consume Resource** /
  **Refund Resource**, **Place Measured Template** and `/award` change actors or create scene
  documents: use a throwaway token.
- `/macro` (`/m`) runs arbitrary code; do not use it. **Export Chat Log** is a file download:
  ask the user first.
- Put a marker word in test messages or roll flavor (e.g. `/r 1d20 # test`) so they are easy to
  delete. Afterwards reset the mode to **Public as User** and **Dice Configuration** to the
  defaults.
