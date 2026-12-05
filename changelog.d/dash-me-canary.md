### Tests

- **Secret canary for My character:** the seeded-secret suite now also reads `/api/me`, the party stash, the party sheets and the party print page as a player, and checks that no GM secret and nothing of another player's private sheet comes back, and that a player cannot ask for another player's link (audit gap 7).
