### Fixes

- **Claude's NPC chat lines use the token's name:** an NPC now speaks under the name of its token on
  the active scene, not the actor's name (which can be the creature type behind a named character).
  When that name is not clear, the message is refused and the choices are listed; an NPC with no
  token there, but a differently named one elsewhere, needs its token placed on the active scene. A
  speaker that matches nothing is refused too, instead of posting as the GM. Player characters keep
  their own name.
