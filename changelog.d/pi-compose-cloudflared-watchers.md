### Fixes

- **Pi: the tunnel container is watched:** the stage 32 container guard also checks the `tunnel` (cloudflared) container, so a crash loop or failing health check for five minutes posts one line to #gm-bot; with no tunnel container nothing is checked. `deployed-state` now checks the host cloudflared unit (and flags it running next to the tunnel container, one token and two connectors) and names the tunnel container's image tag. Needs a stage 32 rerun on the Pi.
