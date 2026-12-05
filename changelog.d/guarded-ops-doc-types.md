### Tests

- **Guarded writes by document type:** one table-driven test file now applies and undoes a create, an update and a delete of a Scene, Combat, Combatant, journal page, Wall, Region, Playlist and Folder through `applyGuardedOps`. A Macro create with a command a plan may not write, a Macro create from another feature, and a Macro update of `command`, `type` or `ownership` are refused, and removing either of those two checks turns a test red. The change journal now has a create, update and delete test for lights, sounds, tiles, drawings, regions, levels and measured templates.
