### Fixes

- **Pi stages piped over ssh no longer lose their last lines:** `svc_exec` closes stdin for the command it runs, so a stage fed in with `ssh foundry-pi bash -s` keeps its own script. Before, `docker exec -i` read the rest of the stage (stage 27 stopped silently with exit 0, stage 30 lost its closing lines). A caller that feeds data in uses the new `svc_exec_stdin`. A container test pipes a stage and checks that every line after the call runs.
