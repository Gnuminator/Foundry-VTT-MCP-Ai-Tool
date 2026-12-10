### Fixes

- **The dashboard no longer drops its link to the bridge when one read is slow:** a read that
  timed out (the 4 second recording-health check on a world with many modules, or any 15 second
  read) tore the whole control socket down, so every call in flight on it failed with "The
  dashboard lost its link to the bridge" and the link reopened 15 to 30 seconds later. The socket
  now comes down only when nothing at all has come back for a whole request window; a slow call
  fails alone. A timed-out request and a closed channel now log a warning with the reason
  (Backlog `modules-all-bridge-link-flake`).
