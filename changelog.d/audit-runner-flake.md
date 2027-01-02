### Changed

- The merge runner waits for main's automatic CI rerun after a red first attempt instead of stopping,
  stops on a red second attempt, and looks every 30 seconds while main's CI runs.
- The merge gate skips its drift check when the PR head already contains main's tip and CI ran the
  same guards on it.
