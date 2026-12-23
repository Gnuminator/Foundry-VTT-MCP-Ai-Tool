### Dashboard

- **On the Pi's container stack the dashboard no longer comes up without the GM/player split:** with
  `DASHBOARD_REQUIRE_SPLIT=1` (set in `deploy/pi/compose.yml`) it refuses to start, with a log line saying what to fix, when neither `GM_DASHBOARD_TOKEN`
  nor `GM_EMAILS` is set, for example when `dashboard-access.env` is missing. Before, every visitor was then the GM.
  Stage 5 and stage 24 (`up`, `cutover`) refuse first, with nothing changed. Other setups, the systemd units included,
  are unchanged.

### Orange Pi

- **The game-night watch reports a dashboard with the split off:** the dashboard check now fails when
  `/api/health` says `splitEnabled: false`. The watch on the Pi gets this when stage 29 is run again.
