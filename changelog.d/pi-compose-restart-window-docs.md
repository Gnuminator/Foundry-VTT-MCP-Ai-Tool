### Orange Pi

- **No false crash loop for the Assistant GM container:** `deployed-state` treats a running gm-browser container whose last start fell in the nightly backup window (04:30 to 08:00 Pi time) as routine, whatever its restart count. A start at another time, or a container in the restarting state, still fails (Compose audit item 5).
- **Pi docs match the Docker stack:** no ported stage is described as refusing on a cut-over Pi any more, and stage 27 is no longer called unported (Compose audit item 8).
