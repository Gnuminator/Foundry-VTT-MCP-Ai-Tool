### Fixes

- **Claude cannot apply a delete in the same breath as it plans it:** when Claude applies a destructive planned change, it is refused in the plan's first 10 seconds, so planning a delete and hearing "go ahead" no longer deletes at once; Claude has to show the plan and apply after the GM's next message. The dashboard and the Foundry windows are not held back. This is a speed bump, not proof of a human yes.
