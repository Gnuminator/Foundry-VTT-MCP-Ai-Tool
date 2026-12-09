### Test kit

- **Game Settings waits for its search filter:** the foundry-controls settings step opens Game Settings and now waits until the window is fully rendered and its debounced search filter has fired, so a quick close no longer makes Foundry core's filter (run through the settings window Monk's Player Settings replaces) fail with "reading 'querySelector'" on the GM page. The kit still fails on that error anywhere else (`kit-foundry-controls-monks-settings-race`).
