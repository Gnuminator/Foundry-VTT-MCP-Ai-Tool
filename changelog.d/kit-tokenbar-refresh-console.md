### Fixes

- **Test kit: the settings save row excuses a monks-tokenbar page error:** monks-tokenbar 14.01 throws on a null (`refresh`, earlier `buttons`) on the player page when a world setting is saved, which failed foundry-controls in licensed full. Third-party code; the row now names it (`kit-tokenbar-refresh-console`).
