### CI

- **Stage 23 and 24 scenarios are required:** the cutover and rollback container scenarios of the Pi Compose stages are now a shard of ci.yml's `pi-container` matrix, so `ci-all-green` waits for them on every PR that touches a Pi input; the advisory `pi-images.yml` workflow no longer runs them (backlog `pi-images-required`).
