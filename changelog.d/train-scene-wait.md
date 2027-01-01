### Tests

- **The merge train waits for the map:** when another test left a different scene active on the test
  server, the merge runner looked at the map before it was drawn and stopped. It now waits until
  Test Arena is viewed and drawn.
