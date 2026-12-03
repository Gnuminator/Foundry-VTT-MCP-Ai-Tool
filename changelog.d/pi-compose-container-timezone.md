### Pi container time zone

- **The Pi stack's containers now keep the Pi's local time:** Foundry, the bridge, the dashboard, the Assistant GM and the Discord bot mount `/etc/localtime` read-only, as the Syncthing service already did. Before, they ran in UTC, so a recording started 08:31 CET was named `2026-12-03_0731-discord` instead of `0831`. A compose test checks the mount on every service. The Pi picks it up on the next recreate of the containers (pi-compose-container-timezone).
