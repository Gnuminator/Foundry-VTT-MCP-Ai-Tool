### Process

- **`/ready` no longer refuses at a full merge train:** when the merge train being full is the only thing the gate objects to, `/ready` writes the ready line and says the merge runner runs `live:roundtrip` and `--train-reset` first. Any other refusal still counts.
