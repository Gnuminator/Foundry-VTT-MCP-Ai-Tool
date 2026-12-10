### Orange Pi

- **Stage 13 pins Actor Studio `2.10.5-aitool.14`:** the stage still pinned `aitool.13` and refused on 2026-12-10, because stage 25 had already installed `aitool.14` (the downgrade guard held, nothing changed). The pin and its sha256 now match stage 25's. `npm run studio:pin-check` also compares stage 13's pin with the module archive's `pinned.json` and fails (exit 4) when the two differ, so the stages cannot drift apart again. The stage 13 rerun on the Pi waits for the next release sitting.
