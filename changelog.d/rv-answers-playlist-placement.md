### Fixes

- **Changing music replaces it:** `play-playlist` stops the other playing playlists (not soundboards)
  first, and fails with the reason for a playlist that does not exist, has no sounds or is a
  soundboard, instead of reporting success.
- **New creatures land on the map:** creatures added to a scene are placed inside the map, not in the
  padding around it, and not on top of each other or of tokens already there.
- **Quest journal updates keep the text:** a completion or failure note on a page that ends another
  way was dropped while the tool said "verified". It is now added at the end, and "verified" means
  the saved page holds the new text.
