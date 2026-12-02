### Pi

- **Stage guard lists, one file per stage:** the pinned Compose-port lists moved from the shared `scripts/pi/stack-stages.txt` into `scripts/pi/stack-stages.d/<stage>.txt`, so parallel stage-port PRs each edit only their own file and stop conflicting. The guard test and the container scenario read the folder and see the same data as before (backlog `pi-guard-per-stage`).
