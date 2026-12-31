### Dashboard

- **The dashboard naps when nobody is there:** with no page open, no one but the Assistant GM in the
  world and no play session, it asks Foundry far less often after 10 minutes (new events and who is
  online once a minute, the rest every 10 minutes). Opening a page wakes it at once and shows
  "waking up" for a moment rather than an old fight; a person joining is noticed within about a
  minute. If it cannot tell who is online, it stays awake (`DASHBOARD_BRIDGE_USER` names the
  Assistant GM).
