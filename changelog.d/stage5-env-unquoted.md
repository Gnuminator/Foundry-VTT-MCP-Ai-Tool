### Orange Pi

- **Stage 5 reads its env files instead of sourcing them:** `assistant-gm.env` and `check-world.env` are read with the same key=value reader as the other stage env files, so an unquoted Compose-style value such as `ASSISTANT_GM_USER=Assistant GM` no longer kills the stage at provisioning. An empty user or password is refused before anything is stopped, and a failed provisioning after a `FORCE_WORLD=1` switch puts the previous world back in `options.json` and starts Foundry again. Backlog: stage5-check-world-env-unquoted.
