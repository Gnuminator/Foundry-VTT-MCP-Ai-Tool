### Orange Pi

- **Stage 14 rollback puts the modules back too:** the system trial keeps a copy of the module folders (hard links, no extra disk), and `MODE=rollback` restores the module set from before the trial: a module changed or removed by stage 25 comes back, one added during the trial moves aside, and what it replaced is kept in the rollback's archive. The bridge and `aitool-content` stay as they are. Stage 25's trial warning and the trial docs say so (Backlog `stage14-rollback-modules`).
