### Changed

- The development guard for the Orange Pi (`.claude/hooks/guard-remote-commands.mjs`) now asks for package installs,
  files written under `/opt`, `docker compose up`, more ways of changing the system snapshots, commands run through
  `xargs` or `command`, and the repo's PC scripts that open ssh themselves.
- The same guard now denies a command whose check does not finish in 8 seconds or fails, instead of letting it through
  when the hook times out.
