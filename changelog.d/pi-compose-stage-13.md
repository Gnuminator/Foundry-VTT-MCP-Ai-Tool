### Orange Pi

- **Stage 13 (player creation) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so Actor Studio's build and its world settings could not be set. It now uses `use_stack` and the lib.sh `svc_` helpers: Foundry and the Assistant GM browser are the two existing containers, stopped and started (never recreated), and a failed run puts options.json, the old module and both containers back. A Docker daemon that stops answering refuses the run before anything changes. On a Pi with systemd units it behaves as before. The Pi run is a sitting (D-153).
