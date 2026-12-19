### Tests

- **Test kit hero builder:** the Trait audit in `createHero` only looks at the class and subclass this call added, so an existing hero no longer gets a false "dnd5e never offered the step" warning.
- **Macro guarded writes:** a test now pins that unsetting a forbidden Macro key is refused, and one test title no longer claims more than it checks.
