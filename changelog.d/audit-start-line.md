### Developer tools

- **Session start alerts without the control center:** the hook reads the recordings folder itself for missed or paused session notes (recordings over 14 days old are left out) and drops the "Control center not answering" line. It also warns a worktree whose `CLAUDE.md` is not the vault master's (audit picks h3 and h17).
- **Weekly points from saved plan readings:** each session start, `usage:week` and `usage:now` save the plan meter's weekly percent to `plan-readings.jsonl`; the older rows in the vault note `Usage log (measured).md` are still read.
