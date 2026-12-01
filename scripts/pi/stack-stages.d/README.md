# Which stage scripts (scripts/pi/remote/) deal with the Docker stack

One file per stage, `<stage name without .sh>.txt`, holding one line: `FILE MODE`.

- `refuse`: the stage calls refuse_when_cut_over and refuses on a cut-over Pi (the port is still to do, D-153).
- `use_stack`: the stage calls `use_stack` and drives the four services through the `svc_*` helpers of lib.sh (works on units and containers).

This folder is the one place the pinned lists live (cutover-guard.test.mjs and
container-test/cutover-guard-scenarios.sh read every `*.txt` here): only a use_stack stage and lib.sh may call
stack_docker or stack_compose, and every listed stage must keep its guard. A port lane edits ONLY its own stage's
file here (refuse to use_stack), so two parallel port PRs never touch the same file. Stages with neither guard are
in NO_GUARD in the test.
