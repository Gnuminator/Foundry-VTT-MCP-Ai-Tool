### Bridge

- **Call log says which PC asked:** a GM connector's calls carry its short install id, and "who uses
  what" and `usage:calls` count calls per PC (in "who uses what" the number is in the report's data;
  the board does not show it yet). A page that refreshes itself (the same tool every 30 seconds) is counted
  apart from what people asked, and no longer counts as "last seen".
- **A much smaller call log:** the dashboard's successful reads are now one line per tool per hour
  with a count (about 34 KB a day instead of 10.7 MB, measured by replaying one day from the Pi).

### Tests

- **`usage:calls -- --pi` works again:** it reads only the days asked for and leaves the dashboard's
  lines on the Pi; the wrong note about an old connector build is gone.
