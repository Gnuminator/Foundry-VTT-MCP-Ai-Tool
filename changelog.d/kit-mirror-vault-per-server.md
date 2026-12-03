### Tests

- **Kit: the Obsidian mirror scenario uses the target server's vault:** `obsidian-mirror-live` read server A's vault when the kit ran on B and failed; it now takes `<Root>\obsidian` of the server picked by `FOUNDRY_TEST_SERVER` and refuses any other folder.
