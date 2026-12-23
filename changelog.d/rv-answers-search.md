### Fixes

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
