### Orange Pi

- **The hourly board report says Foundry is up on the Docker stack:** on a Pi where the stack runs as containers, `foundry.serviceActive` now comes from the Foundry container, not from `foundry.service` (which is off on purpose there). A failed leftover unit no longer shows as a problem while the container runs, and a stopped container shows as one. On a Pi with systemd units the report is unchanged.
