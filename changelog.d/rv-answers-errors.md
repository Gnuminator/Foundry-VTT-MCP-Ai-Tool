### Fixes

- **Claude is told why a tool failed:** ten tools (create-actor-from-compendium, the NPC and feature
  builders and the quest journal tools) answered "An unexpected error occurred" for everything from
  writes being off to Foundry being closed. They now pass the real reason on.
- **Not connected is not "requires D&D 5e":** a world that could not be read is no longer reported as
  another game system, and the first "not connected" answer tells Claude to tell the GM and not to
  retry.
