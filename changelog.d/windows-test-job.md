### Tests

- **Windows tests in CI:** a `windows-tests` job runs the tests that drive PowerShell scripts on a
  Windows runner, including the installer and session-notes ones that were skipped before. It runs on
  pull requests that change a Windows input and on every release pull request, so the release guide
  no longer asks for a full local `npm run green`.
