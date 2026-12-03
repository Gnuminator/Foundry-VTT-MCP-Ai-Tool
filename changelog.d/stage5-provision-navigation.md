### Fixes

- **Pi stage 5-check-world provisioning survives a page reload:** the Assistant GM driver's provision step (and the script mode's module enable) now waits out a Foundry reload that lands in the middle of a step and runs the step again, instead of failing with "Execution context was destroyed". Other errors still fail at once. The Pi rerun of 5-check-world is still open (item `stage5-check-world-provision-navigation`).
