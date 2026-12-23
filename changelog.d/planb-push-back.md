### Orange Pi

- **A world played on Plan B can go back to the Pi:** `restore.ps1` records what it restored, and
  `push-back.ps1` uses that record. The world's active modules are named as already on the Pi, and
  assets the Pi already has (or lacks too) no longer stop the push-back. A file added or changed on
  the PC that the bundle does not carry still does; `-AllowNewFiles` goes on.
- **Plan B game night checks:** `start.ps1 -GameNight` refuses an old restore (`-AllowOld` overrides),
  `check.ps1` reports an answering Pi as a problem on a game night, and both name a version
  difference between the restored module and the tool on the PC. The runbook says Plan B works at
  the table only for now.
