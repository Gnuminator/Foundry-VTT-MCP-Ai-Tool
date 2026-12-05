### Fixes

- **One home for the project's folders:** the test servers (`C:\FoundryTest`, B, C, the archive) and the
  campaign copies now follow `FVTT_DATA_DIR` the same way Plan B and `FoundryAI` already did, so they can
  move under `C:\FoundryData` without a path edit; nothing changes until a folder is moved. The merge
  runner's gate checkout defaults to `.aux\gate` inside the project folder (the old `-gate` sibling is
  used while it still exists), and `.aux` is ignored by git and lint.
