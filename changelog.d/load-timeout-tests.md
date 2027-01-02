### Tests

- **Tests that failed only because the PC was busy:** the outcome polling, Library and attachment tests now use a clock that stands still, and the handout press test no longer times a render on a PC with other work. The 10 second render limit is checked on the GitHub runner (best of three), or by hand with `PRESS_TIMING=1` (`mcp-load-timeout-tests`).
- **`npm run ci:health` names failed tests:** the top 10 failed tests of the last 100 CI runs, how often each one was flaky (the same job passed on the same commit), and the failed names per run. `--no-tests` skips it.
