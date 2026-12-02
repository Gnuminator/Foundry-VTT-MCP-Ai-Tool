### Docs

- **Rebuild order ends on Compose:** the written rebuild of the Pi now continues after the restore with stage 23 and stage 24 `MODE=cutover`, then the stages the old Pi had run. The stage table in Part B lists every stage to 37. The rebuild drill still builds a Pi on units and now says so plainly in its report, in `check.sh` and in the docs: the move to Compose is not rehearsed in the container (pi-compose-rebuild-drill).
