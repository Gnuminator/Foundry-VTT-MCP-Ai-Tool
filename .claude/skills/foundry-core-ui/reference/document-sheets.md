# Core Document Sheets and Config Windows

Scope: v14 core sheets and configuration windows that are not actor/item system sheets: the
**Actor**/**Item** core frame (window controls only; dnd5e's own tabs and fields are in
`dnd5e-actor-sheets.md`), **Journal Entry** sheet and its page editor, **Scene Configuration**,
**Token Configuration** / **Prototype Token**, **Roll Table** sheet, **Playlist** / **Playlist
Sound** config, the **Compendium** pack window and pack configuration, **Macro** config, **Cards**
/ **Card** config, **Folder** config, **Sheet Configuration**, and the window header buttons shared
by document sheets (Configure Sheet, Prototype Token, Copy UUID/ID, Import).

Conventions:

- **Bold** text is the exact English label from `C:/FoundryTest/app/public/lang/en.json`, read via
  its dotted key (e.g. `SCENE.TABS.SHEET.basics`).
- "GM" means `game.user.isGM`. Most sheets require at least Owner permission on the document to
  edit (`editPermission`, usually `OWNER`); Observer can view read-only.
- All of these are ApplicationV2 sheets (`HandlebarsApplicationMixin(DocumentSheetV2)` or similar):
  they auto-save per field in some cases (`form.submitOnChange: true`, e.g. the Journal Entry
  frame) and only on an explicit save button in others (`form.closeOnSubmit: true` with a footer
  **Save**/**Update** button, e.g. Scene/Token/Playlist/Macro/Cards config). Check each entry below.
- Related pages: `configuration-menus.md` (Settings sidebar and its windows), `sidebar-tabs.md`
  (directories that list and create these documents), `dnd5e-actor-sheets.md` (Actor/Item content).

## How to reach it

- Every entry here opens from a sidebar directory tab (Journal, Scenes, Actors, Items, Tables,
  Playlists, Compendium packs, Macro hotbar/directory, Cards, Folders) or from a placeable on the
  canvas: double-click (or single-click a name in a directory) opens the document's own sheet;
  right-click opens a context menu with **Edit**, **Configure Ownership**, **Duplicate**,
  **Delete**, and per-type extras (below).
- **Configure Sheet** / **Prototype Token** / **Copy UUID** / **Import** are not separate menu
  items: they live in the sheet's own window header (title bar icon buttons, or a dropdown behind
  the header's "Toggle Controls" gear/ellipsis button). See "Window header buttons".
- Scene/Token/Grid config can also open from the canvas: right-click the scene tab in Navigation,
  or right-click a placed token and use the HUD's **Open Configuration** button (`fa-solid fa-cog`),
  or double-click it.

## Actor and Item core frame

- Both `ActorSheetV2` and `ItemSheetV2` (`C:/FoundryTest/app/client/applications/sheets/{actor,item}-sheet.mjs`)
  are thin ApplicationV2 base classes; dnd5e supplies the actual tabs/fields (`dnd5e-actor-sheets.md`).
- **Token**: Actor sheet header control (title-bar dropdown), icon person-circle,
  label `DOCUMENT.Token`. Only shown when the actor sheet is editable **and** the actor
  is a synthetic token-actor (`actor.isToken`). Opens **Token Configuration** for that placed
  Token. GM/Owner. Reversible (a document update).
- **Prototype Token**: Actor sheet header control, icon filled person-circle, label
  `TOKEN.TitlePrototype` = "Prototype Token". Shown when the sheet is editable and the actor is
  **not** a token-actor (i.e. normal world/compendium actor). Opens **Prototype Token Config** for
  `actor.prototypeToken`, positioned to the left of the actor sheet. GM/Owner. Reversible.
- **Show Portrait Artwork** / **Show Token Artwork**: Actor sheet header controls, icon image;
  labels `SIDEBAR.CharArt` / `SIDEBAR.TokenArt`. Hidden when the portrait/token image is still the
  default silhouette. Opens an `ImagePopout` (read-only, closable, no side effects). GM/Owner.
- Item sheet adds no extra header controls beyond the shared document-sheet ones (below).
- Both sheets support drag-and-drop of Active Effects (Item) and Items/Effects/Folders (Actor);
  dropping is blocked when `!isEditable`.

## Journal Entry sheet

`JournalEntrySheet` (classes `journal-sheet journal-entry`; default 960x800, resizable; the whole
frame auto-saves, `form.submitOnChange: true`). Two-column layout: a **sidebar** (table of
contents) on the left and the **pages** viewport on the right.

- **Table of Contents (sidebar)**: reached by opening any Journal Entry. Lists every page (and,
  if the entry has categories, groups pages under category headings) with a small ownership icon
  (`fa-eye-slash`/`fa-eye`/`fa-feather-pointed` for None/Observer/Owner). Clicking an entry scrolls
  to that page (`JOURNAL.NavLabel`). Drag-and-drop reorders pages (blocked while locked). GM sees
  all pages; players see only pages they can view.
- **Single Page Mode** / **Multiple Page Mode**: toggle button in the sidebar header
  (`JOURNAL.ModeSingle` / `ModeMultiple`, icons `fa-note`/`fa-notes`). Single shows one page at a
  time with **Previous Page** / **Next Page** arrows; Multiple renders all pages in a scrollable
  column. Client-side view state only (no document write). Anyone with sheet access.
- **Collapse Sidebar** / **Expand Sidebar**: `JOURNAL.ViewCollapse`/`ViewExpand`, caret icon;
  animates the sidebar width to 0. Purely visual, per-viewer.
- **Lock/unlock table of contents**: icon+tooltip toggle (`JOURNAL.LockModeLocked` = "Table of
  contents locked. Click to unlock." / `LockModeUnlocked`); stored as the `core.locked` flag on the
  entry. While locked, pages cannot be drag-reordered. GM/Owner. Reversible (click again).
- **Search** (magnifier icon in the sidebar): two modes toggled by an icon next to the box:
  **Name** (`SIDEBAR.SearchModeName`) or **Full Text** (`SearchModeFull`, searches page content).
  Filters the visible ToC entries live; does not modify data.
- **Add Page**: button labelled `JOURNAL.AddPage` at the bottom of the sidebar (visible only when
  editable). Opens a small creation dialog (name, type dropdown, category dropdown if the entry has
  categories) rather than the full page sheet; on submit it creates a `JournalEntryPage` and opens
  its editor. GM/Owner. Reversible (delete the created page).
- **Page types**: Text (`text`, ProseMirror by default; Markdown/CodeMirror/HTML/plain "hbs"
  variants exist as separate sheet classes for the same `text` schema), **Image** (`image`),
  **PDF** (`pdf`), **Video** (`video`). Each has its own sheet class under
  `applications/sheets/journal/journal-entry-page-*-sheet.mjs`, all sharing the abstract
  `JournalEntryPageSheet` (`mode: "edit"|"view"`, 600x680 window when popped out standalone).
- **Page context menu** (right-click a ToC entry): **Edit** (`SIDEBAR.Edit`, pencil) opens that
  page's editable sheet inline; **Configure Ownership** (`OWNERSHIP.Configure`, GM only) opens
  `DocumentOwnershipConfig` for that one page; **Show Players** (`JOURNAL.ActionShow`, only if you
  own the page) opens the "who to show" dialog (`Journal.showDialog`); **Jump to Pin**
  (`SIDEBAR.JumpPin`, only if the page has a linked scene note) pans the canvas to it; **Delete**
  (`SIDEBAR.Delete`, permanent, confirmation dialog); **Duplicate** (`SIDEBAR.Duplicate`, creates a
  "Copy of ..." page). GM sees all six; a player-Owner sees Edit/Show/Jump/Delete/Duplicate as
  permitted.
- **Show Players** (window header control, `fa-eye`, GM only; in v14 it sits in the window's
  three-dot menu next to the close button, not as its own icon): same "who to show" dialog for the
  whole Journal Entry rather than a single page.
- **Configure Categories** (window header control, `fa-solid fa-chart-tree-map`, shown when
  editable): opens **{Entry} Categories** (`JournalEntryCategoryConfig`, 480px wide,
  `submitOnChange: true`). Lists each category with an inline name field and **sort up/down**
  arrows (drag order is written on every keystroke/click), plus an **Add Page Category** button
  (`+` icon) and a per-row delete (trash) icon. Categories are their own embedded documents;
  deleting one un-categorizes its pages rather than deleting them. GM/Owner. Reversible per field.
- **The page editor / "Save Entry"**: text-family pages (text/markdown/codemirror/html) render a
  footer with a feather-pen **Save Entry** button (`JOURNAL.Submit`) when opened for editing
  (double-click content, or the pencil **Edit Page** button that appears on hover in view mode).
  Other footer/field labels: `JOURNALENTRYPAGE.FIELDS.name.label` = "Page Name",
  `...category.label` = "Page Category", `...title.level.label` = "Heading Level",
  `...title.show.label` = "Display Page Title", `...text.format.label` = "Format". Image pages add
  `FIELDS.image.caption.label` = "Image Caption", `ShowImageOnly`/`ShowImageCaption`; Video pages
  add `VideoDimensions`, `VideoStartTime`, `FIELDS.video.autoplay/controls/loop/volume`. PDF pages
  add `PDFLoad` = "Load PDF".

## Scene Configuration

`SceneConfig` (class `scene-config`, 600px wide, `closeOnSubmit: true`). Footer (shown on every
tab): **Reset to Default Options** (`SCENE.Environment.Reset`, resets the environment/lighting
fields only) and **Save Changes** (`SETTINGS.Save`, submit). Six tabs (`SCENE.TABS.SHEET.*`).

| Tab (bold = exact label) | Key fields / controls                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Basics**               | Scene Name, **Show in Navigation** + **Permissions** (GM Only/All Players), Navigation Name, background image + color, grid size/type shortcut, Darkness Level, Weather Effect.                                                                                                                                                                                                                       |
| **Grid**                 | Grid Type (Gridless/Square/4 hex variants), Grid Size (px) with **Grid Configuration Tool** (drag-adjust via mousewheel/arrow keys), Distance + Units, Style + Thickness + Color + Opacity, Scene Dimensions (Width/Height, link/unlink toggle), Padding Percentage, X-/Y-Shift.                                                                                                                      |
| **Levels**               | New core feature (not a module): a scene can have multiple vertical **Levels**, each with its own background/foreground texture and an elevation range. **Add Level** (`+`), per-level **Edit Level** (pencil) / **Delete Level** (trash, disabled if only one level), **Initial View Position** (X/Y/Zoom + **Capture Current View**), **Initial Level** selector (only shown once >1 level exists). |
| **Visibility**           | **Token Vision** toggle, Fog of War **Exploration Mode** (None/Individual/Shared), Unexplored Image, Explored/Unexplored colors, **Global Illumination** enabled + darkness threshold.                                                                                                                                                                                                                |
| **Environment**          | Base Environment (Luminosity/Saturation/Shadows/Hue/Hue Intensity sliders), Darkness Level + **Darkness Level Lock**, Darkness Environment (**Blend Ambience** toggle + its own Luminosity/Saturation/Shadows/Hue/Intensity).                                                                                                                                                                         |
| **Miscellaneous**        | Linked **Journal Entry** + **Journal Entry Page**, **Scene Playlist** + **Playlist Sound**, **Transition Type** dropdown with a play (preview) button, Duration, **Active Only** toggle.                                                                                                                                                                                                              |

- Levels sub-editor: clicking **Edit Level** (or the info icon next to an inherited field on
  Basics) opens a per-level fieldset with `SCENE_LEVEL.FIELDS.*`: Background/Foreground
  texture+color+tint+alpha threshold, Elevation Range (Background/Foreground Elevation),
  positioning (Anchor/Offset/Scale/Rotation/Fit Mode), per-level Fog unexplored image, and
  **Visible Levels** (which other levels show through). GM only. Reversible per field; deleting the
  only remaining level is blocked (`SCENE_LEVEL.CannotDeleteOnlyLevel`).
- Changing Width/Height on a scene that already has placed objects prompts **Change Scene
  Dimensions?** / **Distorted Scene Dimensions** confirmation dialogs before repositioning objects.
- GM only to open (edit permission on Scene defaults to GM); reversible via re-editing except
  destructive dimension changes, which can shift already-placed tokens/walls.

## Token Configuration / Prototype Token

Same UI (`TokenApplicationMixin`) backs two windows: **Token Configuration** (`TokenConfig`, for a
placed Token instance; title = the token's/actor's name) and **Prototype Token Config**
(`PrototypeTokenConfig`, title `"Prototype Token: {actor name}"`, for `actor.prototypeToken`, the
template new tokens are stamped from). 560px wide, `closeOnSubmit: true`. Five tabs
(`TOKEN.TABS.*`):

| Tab            | Key fields                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Identity**   | Token Name, Display Name (visibility level), Represented Actor / **Link Actor Data**, position fields (Token config only), Elevation, Rotation + **Lock Artwork Rotation**, Token Disposition (Hostile/Neutral/Friendly/Secret), Movement Action.                                                                                                                                                                  |
| **Appearance** | Image Path (+ **Randomize Wildcard Images** on the prototype only, with an image-cycle preview button), X-/Y-/Z-Size, Shape (varies by grid type: square grids get Rectangle variants, gridless gets Ellipse/Rectangle), Scale/Mirror via the texture fields, Tint Color, Token Opacity, and the Dynamic Token Ring group (**Ring Enabled**, Ring/Background Color, Ring Effects, Subject Scale, Subject Texture). |
| **Vision**     | **Vision Enabled**, Vision Range, Vision Angle, Vision Mode, Vision Color, Attenuation, Vision Brightness, Saturation, Contrast; plus a Detection Modes list (**Override Detection Mode** / remove-mode actions) with per-mode range and enabled toggle.                                                                                                                                                           |
| **Light**      | Same field set as the Ambient Light placeable's config (radius, angle, color, animation, darkness activation range); the token itself emits light.                                                                                                                                                                                                                                                                 |
| **Resources**  | **Display Bars**, Bar 1/Bar 2 Attribute pickers (populate from the actor's `getBarAttribute`), plus the Turn Marker group (**Mode**: Default/Disabled/Custom, Animation, Media Source, **Disposition Tint**: Custom-mode fields disable unless Mode = Custom).                                                                                                                                                     |

- Editing a placed Token's position/size live-previews the change on the canvas before you save
  (`_previewChanges`); closing without saving reverts the preview. GM/Owner (`TOKEN_CONFIGURE`
  permission for Token config). Reversible.
- Reached from: right-click a placed token > **Open Configuration** on the token HUD, the
  Actor sheet's **Token** / **Prototype Token** header buttons (Actor and Item core frame,
  above), or double-clicking a token art thumbnail in some sheets.

## Roll Table sheet

`RollTableSheet` (720px, resizable). Genuinely two different layouts depending on mode:

- **View mode** (`TABLE.ACTIONS.ChangeMode.View`, default once a table has results): a single
  read-only-ish part: description, formula, and the results list with a **Draw Result**
  (`TABLE.ACTIONS.DrawResult`, dice-d20 icon) button in the footer. Players with Observer
  permission can draw if the table allows draws with replacement.
- **Edit mode** (`TABLE.ACTIONS.ChangeMode.Edit`): adds tabs **Summary** (`TABLE.TABS.summary`:
  Table Description, Roll Formula placeholder, **Draw with Replacement**, **Display Roll Formula to
  Chat**) and **Results** (`TABLE.TABS.results`: the editable rows). Toggle between modes with the
  view/edit icon button (`changeMode` action) in the header. GM/Owner only for Edit.
- **Results table** (Edit mode): each row: image, name/UUID details (click **Open Result Config**
  to edit type/text/document link/weight/range in `TableResultConfig`), Weight, Range (two number
  inputs), a lock icon to toggle **Toggle Drawn Status**, and a delete icon
  (`TABLE.ACTIONS.DeleteResult`). Footer buttons: **Add New Result** (`createResult`),
  **Normalize Result Ranges** (`normalizeResults`, rebalances ranges to weights), **Reset Results**
  (clears all drawn flags), **Update Roll Table** (submit).
- Dropping an Actor/Item/JournalEntry/etc. onto the sheet body creates a **Document**-type result
  from it automatically.
- Drawing animates a "roulette" highlight through the rows before landing (client-side only, toggled
  by the world setting `core.animateRollTable`).
- Reversible: individual result edits/deletes are normal document writes; **Reset Results** only
  clears the `drawn` flags, it does not undo a draw's chat message.

## Playlist and Playlist Sound config

- **Playlist Configuration** (`PlaylistConfig`, 480px, `closeOnSubmit: true`, footer **Update
  Playlist**): Playlist Name, **Playback Mode** (Soundboard Only/Sequential/Shuffle/Simultaneous),
  Audio Channel, **Sort Mode** (Alphabetical/Manual), Fade Duration (ms), Playlist Description.
  Reached via the Playlists directory's per-playlist gear/edit icon or right-click **Edit**. GM
  only (playlists are GM-authored). Reversible.
- **Playlist Sound Configuration** (`PlaylistSoundConfig`, 480px, `canCreate: true`, footer
  **Create Sound** or **Update Sound** depending on whether the sound exists yet): Track Name
  (auto-filled from the filename when you pick Audio Source), Audio Source (file picker or direct
  URL), Sound Volume, Repeat, Fade Duration (ms), Audio Channel, Sound Description. Reached via
  **Add Sound** in a playlist, or the pencil icon on an existing track. GM only. Reversible.
- Both are plain single-part forms (no tabs).

## Compendium pack window and its configuration

- **Opening a pack**: clicking a compendium's name in the Compendium sidebar tab opens a popout
  **Compendium** window (`Compendium` extends the same directory class as Actors/Items/etc.):
  header with the pack's localized document-type title, a directory list of its contents, search,
  and (if unlocked and you have Owner) a create-entry control. A lock/lock-open icon in the window
  icon reflects `pack.locked`.
- **Copy Compendium ID**: a header title-bar button (`fa-solid fa-passport`,
  `COMPENDIUM.CopyId`) that copies the pack's collection id (`system.pack-name` form) to the
  clipboard and toasts `COMPENDIUM.IdCopiedClipboard`. Anyone who can open the pack.
- **Entry context menu** (right-click an item inside the pack): **Import Entry**
  (`COMPENDIUM.ImportEntry`, world documents only, copies it into the world), for Adventures
  **Export/Edit** (opens the Adventure Exporter), for Scenes **Generate Thumbnail Image**
  (`SCENE.GenerateThumb`), **Delete Entry** (GM, unlocked packs only).
- **Pack configuration is not its own sheet window**: it is the right-click menu on the pack
  in the sidebar directory (GM only). See `sidebar-tabs.md` (Compendium Packs).

## Macro config

`MacroConfig` (720x600, resizable, `canCreate: true`). Single form, no tabs. Fields: Name, Image,
**Macro Type** dropdown (`chat`/`script`), a CodeMirror **Command** editor whose language switches
HTML/JavaScript with the type. Footer: **Save Macro** (submit) and **Execute Macro**
(`execute` action, dice-d20 icon; disabled if the document can't yet be executed, e.g. a
script macro for a player without the `MACRO_SCRIPT` permission). Reached from the hotbar's
**Create Macro** slot, or right-click an existing macro > **Edit** in the Macro Directory
(**Edit Macro** is the hotbar slot's entry).
Script macros are GM-authoring-oriented (players need the `MACRO_SCRIPT` permission, set in
**Game Settings > Core > User Permissions**); chat macros anyone with Owner can run. Executing
saves first if there are pending edits; deleting a macro (`MACRO.Delete`, permanent) is separate,
via the directory context menu.

## Cards config and Card config

Three sheet subclasses share one base (`CardsConfig`; 720px wide; view permission Observer),
picked automatically by the stack's `type`:

- **CardDeckConfig** ("deck" stacks): the only one with tabs (`CARDS.TABS.*`): **Details**
  (Card Stack **Type**, Default Back Image, Description) and **Cards** (initial tab; each row: face
  image, name, type, suit, value, a **Drawn** checkbox (read-only), **Next Face**/**Previous Face**
  carets, **Edit Card**/**Delete Card** icons, plus a header **Create Card** `+` and a **Toggle Sort
  Mode** icon: `CARDS.ACTIONS.ToggleSortMode`, standard vs. shuffled order). Footer, left to
  right: **Shuffle**, **Deal** (opens a deal-to dialog), **Reset** (`CARDS.ACTIONS.Reset`, recalls
  every dealt card; confirmation dialog `CARDS.ResetConfirm`), **Save** (submit).
- **CardHandConfig** / **CardPileConfig** ("hand"/"pile" stacks): no tabs, just the card list
  (rows: face image, name, type/suit/value if `showFace`, Next/Previous Face, and a **Play Card**
  icon when editable) plus a **Toggle Sort Mode** icon on hands only. Footer: Hand adds **Draw**,
  **Pass**; Pile adds **Shuffle**, **Pass**; both keep the shared **Reset**/**Save**. Draw/Pass are
  disabled for a stack that lives inside a compendium.
- All three: dragging a card within the list re-sorts it; dropping one from elsewhere passes it
  into this stack. GM/Owner to edit; Observer can view/play depending on world permissions.
- **CardConfig** (a single embedded Card, opened via the row's **Edit Card** icon): 480px, three
  tabs (`CARD.TABS.*`): **Details** (Suit, Value, Card Stack **Type**, Description), **Faces**
  (repeatable Face Name/Image/Text entries with **Add Face**/**Delete Face**; delete asks
  **Are you sure?** first), **Back** (Back Name/Image/Text). Footer **Save Card**. GM/Owner.
  Reversible except a confirmed face delete.

## Folder config

`FolderConfig` (480px, `closeOnSubmit: true`). Fields: Folder Name (falls back to a placeholder
default name if left blank on create), Folder Color, **Sorting Mode** (Alphabetical/Manual).
Footer button reads **Update Folder** for an existing folder or **Create Folder** for a new one.
Reached via a sidebar directory's **Create Folder** button or right-click **Edit Folder**. Renaming
live-updates the window's own title bar as you type. GM (folder creation/editing is GM-only in
most world directories; compendium folders need pack Owner). Reversible. Related directory actions
(not this window): **Export to Compendium**, **Create Rollable Table** from a folder's contents,
**Clear Folder** (unassigns compendium-only), **Delete All**/**Remove Folder** (permanent vs.
promote-contents-to-parent).

## Sheet Configuration

`DocumentSheetConfig` (id `sheet-config-{id}`, 500px, footer **Save Sheet Configuration**). Title
is `"{Document Type}: Sheet Configuration"`. Two fields: **Sheet**: a dropdown of every sheet
class registered for this document's type (each Document/Item/Actor sub-type can register more
than one, e.g. a system could add alternates), and **Theme**: Light/Dark/whatever the chosen
sheet advertises via its `themes` option, disabled entirely if the sheet declares no theme support.
Hint text distinguishes **This Sheet** (only this document) from **Default Sheet** (GM-only,
changes the type-wide default from **Game Settings > Core > Default Document Sheets**). Reached
from the gear/"Toggle Controls" dropdown on almost any document sheet's header (see next section).
GM/Owner (visibility gated by `SheetRegistrationDescriptor.canConfigure`). Reversible.

## Window header buttons (shared by document sheets)

Every `DocumentSheetV2` window header has, right to left: a **Toggle Controls** button (gear or
ellipsis, `APPLICATION.TOOLS.ToggleControls`) that opens a dropdown menu, plus individual icon
buttons placed directly in the title bar.

- **Toggle Controls dropdown** (`APPLICATION.TOOLS.ControlsMenu`) contains, when applicable:
  **Configure Sheet** (`SHEETS.ConfigureSheet`, gear icon; opens Sheet Configuration above, shown
  only if you can configure this document's sheet); **Configure Ownership**
  (`OWNERSHIP.Configure`, lock icon, GM/Owner; opens `DocumentOwnershipConfig` for per-user
  visibility of this one document); plus any sheet-specific extras merged in by subclasses (Actor
  sheets add **Token**/**Prototype Token**/**Show Portrait Artwork**/**Show Token Artwork**, listed
  under "Actor and Item core frame" above); the base ApplicationV2 also contributes **Detach
  Window** / **Re-attach Window** here when the host lets windows pop out.
- **Copy Document UUID**: individual title-bar icon (`fa-solid fa-passport`,
  `APPLICATION.ACTIONS.CopyUuid`), shown once the document has an id; both left- and right-click
  copy the UUID to the clipboard. Read-only, no side effects.
- **Import**: individual title-bar icon (`fa-solid fa-download`,
  `APPLICATION.ACTIONS.ImportDocument`), shown only when viewing a **world**-type document that
  currently lives **inside a compendium** and you can create that type; copies it into the world
  collection. GM/Owner. Reversible (delete the imported copy).
- Compendium pack windows add **Copy Compendium ID** here too (see "Compendium pack window"
  above), and the standard window chrome (minimize, close) is separate from all of this.

## Driving it from automation

Read-only console snippets for the browser pane's `javascript_tool`. None change state.

Open sheet/config windows, by class name:

```js
[...foundry.applications.instances.values()]
  .filter(a => a.rendered)
  .map(a => ({ id: a.id, cls: a.constructor.name, title: a.title }));
```

Journal Entry view state and Scene Config's active tab (getters, not localized text; stable
across languages):

```js
const j = [...foundry.applications.instances.values()].find(
  a => a.document?.documentName === 'JournalEntry'
);
j && {
  mode: j.mode,
  isMultiple: j.isMultiple,
  locked: j.locked,
  sidebarExpanded: j.sidebarExpanded,
  pageId: j.pageId,
};

const sc = [...foundry.applications.instances.values()].find(
  a => a.constructor.name === 'SceneConfig'
);
sc && { tab: sc.tabGroups.sheet, sceneId: sc.document.id };
```

A document's registered sheet options (matches the Sheet Configuration dropdown):

```js
CONFIG.JournalEntry.sheetClasses.base;
CONFIG.Actor.sheetClasses.character; // typed documents key by sub-type
```

Compendium pack state (Lock/Unlock, Configure Ownership) and an Actor's header-control flags,
without opening any dialog:

```js
[...game.packs].map(p => ({
  id: p.collection,
  locked: p.locked,
  customOwnership: !!p.config.ownership,
}))({
  isToken: actor.isToken,
  canConfigureToken: actor.isOwner,
  protoTexture: actor.prototypeToken.texture.src,
});
```

Window header control **labels** are stable localization keys (`SHEETS.ConfigureSheet`,
`TOKEN.TitlePrototype`, `OWNERSHIP.Configure`, `APPLICATION.ACTIONS.CopyUuid`,
`APPLICATION.ACTIONS.ImportDocument`): search the accessibility tree for those exact English
strings rather than icon glyphs or DOM order, which differ per sheet.

## Safety in the test world

- Sheet and config edits write to the world database and are visible to every connected client
  immediately (or on save, for `closeOnSubmit` forms).
- **Change Scene Dimensions?** / **Distorted Scene Dimensions**: answering **Yes** can reposition
  every already-placed token and wall in that scene.
- **Delete Compendium** (world packs only), **Delete Entry**, **Delete Result**, **Delete
  Card**, **Delete Macro** and **Delete Folder** (with **Delete All**) are permanent.
- **Lock** on a compendium blocks further writes to it (including by the bridge/MCP tools);
  **Unlock** it again.
- **Import All Content** on a compendium and **Export to Compendium** from a folder create many
  new documents at once.
