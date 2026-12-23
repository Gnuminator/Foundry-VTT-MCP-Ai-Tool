### Fixes

- **A monster on another map stays out of the players' feed:** damaging it or giving it a condition
  no longer shows players a line with its name. Players' names and token lists also follow the
  active scene, not the one the GM is viewing.
- **Scenes without a Navigation Name:** players see their real name in the navigation and loading
  bars. The pre-flight check now warns about them, and `switch-scene` says so in its reply.
