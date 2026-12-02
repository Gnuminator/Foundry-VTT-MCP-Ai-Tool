### Orange Pi

- **Stage 7 (the vault) works on the Docker stack:** since the 2026-11-25 cutover it refused to run, so the vault settings could not be changed. It now uses `use_stack`: a changed `bridge.env` or `dashboard.env` recreates only the bridge or the dashboard container (never Foundry or the Assistant GM), after the same quiet check as before, and a refused run is applied on the next one. Syncthing stays a host unit, and the units path is unchanged. Tested with the shared fake docker (seven scenarios, also the units path). The Pi run is a sitting (D-153).
