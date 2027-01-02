### Tests

- **Shorter CI on main:** a push to main no longer renders the two-sided story comparison that only
  a pull request's merge gate reads (the accessibility check stays), and runs the Orange Pi
  container tests only when a Pi file changed. A weekly run on main runs everything.
- **Dead link check green again:** one link to a removed repository is now plain text, and the
  generated plugin copy and three sites that refuse link checkers are left out.
