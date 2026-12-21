# Changelog

## 0.1.2 — Multi-screen builder and persisted screen appearance

- Prompt-to-App accepts multiple screen schemas and exports a navigable React or React Native application source file.
- Screen background colors persist locally through additive SQLite migration 5, including upgrade of existing databases.
- CI builds Windows x64 NSIS and portable packages and smoke-tests installation and launch.

## 0.1.0 — Windows x64 initial release candidate

- Preserves the Electron/React/TypeScript foundation and Phase 1–4 development workspaces.
- Adds a Windows x64 GitHub Actions pipeline for NSIS installer and portable EXE builds.
- Runs build, lint, automated tests, Windows installer/startup/uninstall smoke checks, and SHA256 verification before uploading artifacts.
- A tagged build publishes setup, portable, and checksum assets to GitHub Releases.
- Verified from tag `v0.1.0` by the successful Windows x64 workflow. See [release report](docs/RELEASE_REPORT.md) for commit, asset sizes, checksums and test limits.
