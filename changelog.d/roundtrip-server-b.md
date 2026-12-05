### Fixes

- **`live:roundtrip` runs on test server B or C:** `node scripts/live-roundtrip.mjs --server B` uses B's dashboard (3101) and bridge control port (31524), read from `scripts/test-env/servers.json`, so a roundtrip no longer waits for server A. It still refuses the live bridge ports 31414 to 31416 and every port that is not the chosen server's dashboard or control port; the guard has a unit test (`roundtrip-server-b`).
