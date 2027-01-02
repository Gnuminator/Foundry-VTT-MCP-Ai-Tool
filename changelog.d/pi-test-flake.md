### Tests

- **The flaky Pi container tests are fixed:** the scenario scripts piped long logs into `grep -q`
  under `pipefail`. The writer was killed by the closed pipe, so a check reported text as missing
  (stage 5 turned main red repeatedly) and a negated check could pass wrongly. They now use a
  here-string or the new `grep_all` helper, which read all of their input.
