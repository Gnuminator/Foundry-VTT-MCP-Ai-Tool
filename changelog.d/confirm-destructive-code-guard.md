### Fixes

- **A delete cannot be applied in the same breath as it is planned:** a destructive planned change now refuses to apply in its first 10 seconds, so a model that plans a delete and hears "go ahead" cannot confirm it itself; the GM's separate yes comes later and works as before.
