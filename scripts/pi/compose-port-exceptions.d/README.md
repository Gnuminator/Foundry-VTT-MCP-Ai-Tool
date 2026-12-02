# Stages still to port to Docker Compose

One file per stage, `<stage name without .sh>.txt`, one line per script: `FILE | BACKLOG-ID | reason`.

`compose-port-enforcement.test.mjs` fails when a stage script in `scripts/pi/remote/` calls `refuse_when_cut_over`
(it refuses on Compose) or names the foundry, bridge, dashboard or gm-browser unit in a `systemctl`, `journalctl` or
`enable_unit` call outside a units branch (`if [ "$STACK" = containers ]; ... else ...`), unless the stage has a file here.
The test also fails when a file here is no longer needed, so the list only shrinks: the port lane for a stage deletes
its own file. When this folder holds no `.txt` file, delete it, the exception code in the test and this README.

A call that stays on the units path for good (a read when the Docker daemon is silent, a fallback) says so with a
`# units-path: <why>` comment on its line or the line above. That is never for an unported stage. Both the exception
files and the markers are pinned in the test (`ALLOWED_EXCEPTIONS`, `ALLOWED_MARKERS`): adding one needs an edit there.
