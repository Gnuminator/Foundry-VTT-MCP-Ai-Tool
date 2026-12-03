### Orange Pi

- **`lib.sh` split in two:** the Docker Compose helpers (`use_stack`, `svc_*`, `stack_*`) moved from `scripts/pi/remote/lib.sh` into `lib-stack.sh`, so both files stay under the 1000-line limit. The 21 stages that use them now run as `cat lib.sh lib-stack.sh <stage>.sh | ssh foundry-pi 'bash -s'` and stop with a clear message, before changing anything, when `lib-stack.sh` is missing from the pipe. Docs, the PowerShell senders, the container scenarios and the tests follow.
