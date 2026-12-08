### Fixes

- **Test kit, the recharge probe puts the monster back:** the effect sweep at the end of a probe's restore waited for late effects only after a use, not after a recharge roll, and ran before the chat messages were deleted. It now runs last and waits for a quiet moment after both. The licensed full run of 2026-12-06 on dnd5e 6.1.1 still failed on Faerie Dragon (Older), "effects", after the first fix.
