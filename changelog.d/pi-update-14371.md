### Orange Pi

- **Ready for Foundry 14.371:** the Pi images and stage 2 use Node 24.22.3, which 14.371 needs
  (Plan B and test docs follow).
- **dnd5e 6.1.2:** stage 14 now tries 6.1.2 (release zip pinned by its sha256).
- **Signing in to the Pi from the PC:** with 14.371 and `proxySSL` on, `http://foundry-pi:30000`
  reloads the join page. The test kit's Pi soak opens its own ssh forward to `127.0.0.1`, and the
  kit session, stage 3 and the docs give the forward to use.
