### Tests

- **Module handler gaps:** `setNpcOnStage` (a player character is refused, duplicate names, clear, and the TV text never carries a name the players do not know), the campaign dashboard status toggle (saved status, GM click cycle, player refusal, save failure) and the visibility rules for LIMITED and OBSERVER owners now have tests. `showJournalPage` for a player below OBSERVER is pinned: it is not refused, it asks Foundry to show with `force: false`.
