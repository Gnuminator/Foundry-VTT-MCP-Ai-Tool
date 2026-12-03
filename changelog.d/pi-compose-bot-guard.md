### Fixes

- **Pi: the container guard also watches the Discord bot container:** stage 32 added `discord-bot` to the containers it checks (a crash loop or failing health check for five minutes posts one line to #gm-bot, like the other four); with no bot container nothing is checked. Needs a stage 32 rerun on the Pi.
