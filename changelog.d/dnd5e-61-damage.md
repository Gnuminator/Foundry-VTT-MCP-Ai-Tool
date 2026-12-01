### Tools

- **dnd5e 6.1 damage options (built dark):** on a world with dnd5e 6.1 or newer, `plan-actor-change` damage takes `ignore` (skip only immunity, resistance, vulnerability, modification or threshold) and `downgrade` (damage types, or "all", where immunity counts as resistance and resistance as none), passed to dnd5e's own damage application. `ignoreResistance` still skips everything. On dnd5e 6.0 the two are refused with a clear message and nothing else changes (backlog item dnd5e-61-features, part 3).
