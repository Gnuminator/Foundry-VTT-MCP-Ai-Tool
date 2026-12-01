### Orange Pi

- **Stage 30 (player connector) works on the Docker stack:** since the 2026-11-25 cutover `/mcp/player` answered 404 because the setting lived in a systemd drop-in the containers never read. `compose.yml` now gives the bridge and the dashboard `player-connector.env`; stage 30 (`use_stack`) copies the table where the containers can read it, puts the allowed hosts into `deploy/pi/.env`, and recreates only those two containers on a quiet Pi. `CHECK=1`, `UNDO=1` and `DRY_RUN=1` work on both paths, with a new Compose test scenario (D-153). The Pi run is a sitting.
