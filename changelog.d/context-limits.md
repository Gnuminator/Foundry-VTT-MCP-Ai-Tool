### Development

- **Context limits:** main-checkout and 3D sessions plan their handover at 400k, get a second warning at 450k and are
  blocked at 500k; worktree lanes plan at 300k and are blocked at 350k. The block no longer stops scratchpad writes
  behind a shell variable, writes in `C:/FoundryAI`, `git checkout --detach` or `git merge --abort`.
