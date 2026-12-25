### Dashboard

- **Turn on also starts the play session:** every **Turn on** button now marks the play session when
  none is running, as **Start session** does, so the Pi's game-night watch starts either way. A
  running session is left alone.

### Orange Pi

- **The bridge log survives a deploy:** on the container stack the bridge writes its log at info level
  into the data folder (`logs/mcp-server.log`), not the container's own `/tmp`.
