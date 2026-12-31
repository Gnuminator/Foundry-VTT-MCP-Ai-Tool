### Tests

- **Merge train clears leftover fights:** before the live steps, the train deletes any fight another
  session left in the test world. One left running made the write sweep act on the wrong fight and
  stopped the merge runner on 2026-12-31.
