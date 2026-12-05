### Discord bot

- **A recording recovered after a crash is usable by the notes run:** converting a session that has no `raw/session.json` now writes one from the track headers and the event log (tracks, user ids, names, start time, `stopReason: "recovered"`), so the consent step and the session notes accept it like a stopped session.
