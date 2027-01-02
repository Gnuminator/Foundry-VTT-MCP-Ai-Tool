### Process and tooling

- **Lane hooks:** `git commit -qm` and variable paths no longer make the Backlog guard refuse vault commits, and reading the Backlog is no longer refused because something else is copied or teed; files in worktrees are formatted on edit; only the current model ids are accepted, kept in one place, and search agents cannot run on Opus (`audit-hooks`, `model-ids-5-6`).
- **Removed:** the token budget hook with `npm run token:budget`, the tool-added reminder, and the `ci-doctor` agent with `npm run ci:evidence`.
