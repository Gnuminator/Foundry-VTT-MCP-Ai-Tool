### Test kit

- **Modules the old system refused stay off after a system update:** a kit world made on dnd5e 6.0.6 saved travel-pace 5.4.1 (needs dnd5e 6.1.0) as off, and nothing switched it on after the move to 6.1.1, so the `module-load` scenario failed ("Strahd modules not active: travel-pace"). `kit:run` now runs `kit init` after the world starts for any profile with modules; it enables what is still off, makes sure the three kit users and the bridge user exist (the same init the world got when it was made), and changes nothing else. Not a 6.1.1 problem in the module itself.
