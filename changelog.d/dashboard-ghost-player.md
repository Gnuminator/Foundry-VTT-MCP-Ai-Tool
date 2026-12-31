### Fixes

- **Removed users are forgotten:** the dashboard drops a user that no longer exists in the world,
  so it stops asking for that player's sheet every minute. A sheet read that fails now names the
  player in the log, once per reason (dashboard-ghost-player).
