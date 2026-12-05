### Tests

- **The /record handlers are testable:** `/record start`, `stop` and `status`, the stream-error report and the memo download moved out of `bot.ts` into `record-handlers.ts`, which takes Discord and the voice connection as arguments. New tests cover a failed voice join, a stopped recording finalising every file, one speaker's file failing while the others keep recording, an oversize memo, the recorder config parsing and a full disk (ENOSPC) ending a session cleanly. No behaviour change.
