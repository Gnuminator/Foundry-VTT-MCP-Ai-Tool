### Tools

- **Factions and renown switch on only with dnd5e 6.1 (built dark):** `get-renown` and `plan-renown-change` now check the world's dnd5e version. On 6.0.x `get-renown` scans nothing and says renown needs 6.1 or newer, and `plan-renown-change` refuses with the same message instead of a misleading "Renown Scores is off". On 6.1.0 or newer nothing changes (faction actors, renown items, group renown). Backlog: dnd5e-61-features.
