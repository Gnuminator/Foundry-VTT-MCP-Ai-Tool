### Pi stage scripts keep to Compose

- **A Pi check that keeps the Compose port from sliding back:** a new test fails when a stage script still refuses on a cut-over Pi (`refuse_when_cut_over`), or runs `systemctl`, `journalctl` or `enable_unit` on the Foundry, bridge, dashboard or gm-browser unit outside a units branch, so a new stage cannot quietly fall back to the old units. The stages still to port (3, 5's check world, 28) are the only exceptions, one file each with a reason and the Backlog item that removes it; the list can only shrink (`pi-compose-enforcement-test`).
