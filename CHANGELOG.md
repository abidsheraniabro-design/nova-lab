# Changelog

## 0.1.0 — Windows x64 initial release candidate

- Preserves the Electron/React/TypeScript foundation and Phase 1–4 development workspaces.
- Adds a Windows x64 GitHub Actions pipeline for NSIS installer and portable EXE builds.
- Runs build, lint, automated tests, Windows installer/startup/uninstall smoke checks, and SHA256 verification before uploading artifacts.
- A tagged build publishes setup, portable, and checksum assets to GitHub Releases.
- This entry becomes a verified release only after the tagged Windows workflow succeeds and its release assets are checked.
