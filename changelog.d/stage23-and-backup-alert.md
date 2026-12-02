### Orange Pi

- **Stage 23 keeps the dashboard hosts and the player vaults key on Compose:** it now also reads `DASHBOARD_ALLOWED_HOSTS` from `dashboard-access.env`, so a rebuilt or fresh `.env` no longer drops the Cloudflare hosts (the dashboard answered 421 for them), and it falls back to the `.env` player vaults folder when there is no systemd drop-in. `deployed-state` fails when a host in `dashboard-access.env` is missing from the dashboard container.
- **The backup alert names the right restart on Compose:** when `foundry.service` is not enabled (the Compose cutover disables it), the #gm-bot line says `docker start foundry-ai-tool-pi-foundry-1` instead of `systemctl start foundry.service`, which would have started a second Foundry on the same data folder.
