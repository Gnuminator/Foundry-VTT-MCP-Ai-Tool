### Fixes

- **A roll that stops on a dialog says so:** with Automated Conditions 5e, an attack can open the roll dialog in the GM's window ("Cannot See Target"). `use-npc-activity`, `roll-npc-check` and `use-item` with `rollAttack` now answer within a second that it is waiting there, instead of timing out or saying the roll was made. The GM's button press posts the roll, and for `use-npc-activity` the damage after it.
