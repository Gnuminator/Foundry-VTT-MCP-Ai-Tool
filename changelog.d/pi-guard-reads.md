### Changed

- The development guard for the Orange Pi (`.claude/hooks/guard-remote-commands.mjs`) no longer stops plain reads
  (`iptables -S`, `nft list`, `ufw status`, `passwd -S`, reading `/etc/passwd`, listing snapshots). It now asks for
  package installs, files written under `/opt`, `docker compose up` and the repo's PC scripts that open ssh
  themselves. Local work written beside an ssh command is still judged with it.
