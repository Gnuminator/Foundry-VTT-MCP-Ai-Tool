### Development

- **Merge runner, fewer GitHub calls:** a finished commit's CI checks are read once instead of every
  round, and main's rules at most every 10 minutes. A normal round went from 10 GitHub core requests
  to 2.
- **Merge runner, new train worker:** a change to the train worker or `ensure-scene.mjs` on main now
  brings the runner's checkout up to date before the next roundtrip, and restarts the runner.
- **`lane-ready`, rate limit:** when GitHub's hourly budget is spent it says so, with the time to try
  again, instead of listing checks as missing.
