# Eberron: Forge of the Artificer (`dnd-forge-artificer`)

Verified on Foundry 14.370 / dnd5e 6.1.x, module 2.0.0, 2026-12-19 (test server A, worlds `ai-tool-test` and `strahd-kit`). Parts not clicked through are marked "(not verified)".

**Verdict: keep.** It is the official 2024 Artificer, which Ask plays. It is licensed content (bought on the Foundry marketplace 2026-12-18); it stays on private servers and never in the repo.

**For Danni's guides:** This is the official 2024 Artificer class from the Eberron book, with its subclasses (Alchemist, Armorer, Artillerist, Battle Smith, Cartographer), the Eberron species and backgrounds, and the magic item plans. Players pick it in Actor Studio like any other class.

## What it does

Official module from the Foundry team (id `dnd-forge-artificer`, version 2.0.0). Needs Foundry 14 and dnd5e 6.1.0 or newer. It holds the book as a journal and the game data as compendium packs. Source book code on the items is `EFA`.

| Pack         | Type         | Entries | Holds                                                                                                           |
| ------------ | ------------ | ------- | --------------------------------------------------------------------------------------------------------------- |
| `options`    | Item         | 194     | 1 class (Artificer), 5 subclasses, 5 species, 17 backgrounds, 153 feats and class features, 5 spells, 5 elixirs |
| `items`      | Item         | 25      | Eberron equipment                                                                                               |
| `bastions`   | Item         | 26      | Bastion facilities and bastion feats                                                                            |
| `book`       | JournalEntry | 38      | The book                                                                                                        |
| `tables`     | RollTable    | 8       | Roll tables                                                                                                     |
| `actors`     | Actor        | 47      | Creatures and vehicles                                                                                          |
| `scenes`     | Scene        | 3       | Maps                                                                                                            |
| `adventures` | Adventure    | 2       | Adventures                                                                                                      |

The species are Changeling, Kalashtar, Khoravar, Shifter and Warforged. There is no Rock Gnome here: that is the Player's Handbook's Gnome. Magic item plans are feats in `options` (Replicate Magic Item, Magic Item Adept, Master and Tinker). The ids are readable (`efaArtificer0000`, `efaArtillerist00`).

## Settings we use and why

None of its own. What matters is who points at it:

| Where                  | Setting                               | Value                                                                          | Why                                                                     |
| ---------------------- | ------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| AI Tool, stage 22      | seven-book baseline (`SOURCES`)       | `options` and `items` are copied into the `world.player-*` packs               | Players only see the world packs; the module packs are hidden from them |
| AI Tool, stage 22      | `SUPERSEDED_BY_FORGE` in the baseline | Tasha's Artificer, Infusions, Specialist and four subclasses are not copied    | A search for "Artificer" gives one class, the 2024 one                  |
| Actor Studio, stage 13 | `compendiumSources`                   | after the baseline the world packs; before it `options` and `items` are listed | Same list as the Player's Handbook                                      |
| AI Tool rules search   | `DEFAULT_RULES_PACKAGES`              | `options`, `items` and `book`, right after the Player's Handbook               | Rules questions find the 2024 Artificer first; adventures stay out      |

## How it interacts with the AI Tool

- The old Tasha's entries stay in `aitool-content.classes` (hidden from players, never deleted); characters that already hold one keep it (an actor owns its copy).
- `plan-pc-creation` and `search-compendium` read the world packs and the module packs by uuid like any other pack.
- Nothing here quotes the book. Tools name packs, not rules text.

## Gotchas on Foundry 14 / dnd5e 6

- Install: the setup screen's package list shows it as owned by the licence; the install needs no file. Do not edit its files (`signature.json`).
- The Rock Gnome cantrips can double on a new character (cast activity duplicates spells); check a level 3 Rock Gnome Artificer after building.
- Removing the module breaks the "came from" links of every copy and any Actor Studio source naming it (not verified).
