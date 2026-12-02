### Pi

- **Stage 28 (GM watchdog) retired:** the page watchdog lives in the driver, which the `gm-browser` image carries, so stage 5 rebuilds it with every release and the stage that swapped the driver file on a units Pi is gone. The driver tests moved to `assistant-gm-watchdog.test.mjs` (Compose port audit; D-153).
