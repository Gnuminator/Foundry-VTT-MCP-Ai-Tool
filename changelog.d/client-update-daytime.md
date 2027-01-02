### Fixed

- **The client's automatic update now looks again during the day:** it checked only when you signed
  in to Windows, so a release put on the table later was not picked up until the next sign-in. It
  now also checks about every hour, with and without the tunnel. It still does nothing unless
  switched on, and still waits while Claude Desktop runs. If an installer fails, that version is not
  retried on its own for 12 hours. Installing this version once turns the hourly check on.
