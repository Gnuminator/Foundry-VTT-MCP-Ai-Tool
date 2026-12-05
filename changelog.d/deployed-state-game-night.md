### Pi

- **deployed-state reads what a game night needs:** on the Compose stack the Pi health check now also reports Foundry's active world (a trial or kit world is a warning that names it), the bridge's Foundry module link, free space on the data disk, the Discord bot's status endpoint (answers and logged in), and fails for an expected service that has no container at all. The bot's status endpoint gains a `loggedIn` field for it (backlog `deployed-state-game-night`).
