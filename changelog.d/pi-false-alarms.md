### Orange Pi

- **Fewer false alarms:** the game-night watch no longer reports the recorder as down for a quiet speaker or a record
  nudge, and `deployed-state` no longer calls a unit or container a crash loop for restarts older than 24 hours.
- **Small fixes to the stage scripts:** stage 21 waits for the recreated dashboard to be healthy; stage 5 refuses a
  short commit id with a clear message; `set-user-password` warns before it replaces another world's test login and
  stage 39 tries that login; stages 3 and 14 say that a world last verified on an older Foundry needs one manual
  launch; the deploy and watch docs match the containers that exist now.
