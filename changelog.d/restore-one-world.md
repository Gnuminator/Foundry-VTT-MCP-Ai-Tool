### Orange Pi

- **Restore one world:** the new stage 39 puts a single world back from the Pi's own nightly restic
  snapshots. It checks the restored copy before anything stops, moves the current world aside instead
  of deleting it, puts it back if a step fails, has a dry run and an undo, and says when the GM logins
  on the Pi no longer match the restored users (rv-pi-fails).
- **Back up after a session:** the after-session page has a step that starts the Pi's backup and copies
  it to the PC once the players have left, so a session's play is not on one disk until the night.
- **A second backup the same day keeps the first:** the Pi's and the PC's clean-up now keep every
  snapshot from the last two days, so a backup after a session no longer removes that day's 04:30
  one. The Pi needs stage 6 run again, and the PC's checkout needs the new `pull-restic.ps1`.
