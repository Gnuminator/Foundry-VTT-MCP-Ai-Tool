### Tooling

- **Backlog items say how they run:** a new `- server: yes` line (beside `- pi: yes`) marks work that
  needs a live test server (A, B or C). `backlog.mjs set <id> server yes`, `add --server`, and `status`
  prints "Free by run kind: PC only, test server, Pi sitting" so a planner can size a wave of lanes.
