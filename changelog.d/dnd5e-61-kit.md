### Tests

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

### Orange Pi

- **The baseline leaves out the old PHB 2024 lineages once the Player's Handbook module is 3.0.0:**
  Actor Studio on the Pi lists the world player packs, which still held aitool-content's Drow, High
  Elf, Wood Elf, Forest Gnome, Rock Gnome, three Tiefling variants and the Open Hand subclass next
  to the module's own Elf, Gnome, Tiefling and Warrior of the Open Hand. `seven-books-baseline.js`
  skips an entry only with module version 3 or later and when the module pack holds its
  replacement, so a world on the older module copies them as before. The next baseline run removes
  copies made earlier and points journal pages that named such a copy back at the kept pack.
  Stage 22 needs a baseline run after the Pi switches to PHB 3.0.0.
