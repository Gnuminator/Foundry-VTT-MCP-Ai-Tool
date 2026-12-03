### Fixes

- **Pi check world provisioning survives a reload that ends the session:** after Foundry reloaded the page while the module was enabled, the Assistant GM driver waited 120 s for a game that never came, because the page had come back at the join screen. The wait now joins again when it sees the join screen, and says so if it still cannot get in (`stage5-check-world-provision-navigation`).
