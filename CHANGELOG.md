# Changelog

## 0.1.5 — first-launch setup

- Adds a persistent first-launch welcome flow, opened before the AI workspace on new profiles.
- Reports actual OS, CPU architecture, logical CPU count, and RAM through a narrow main-process IPC call; shows the OS online hint without treating it as a provider connection test.
- Routes directly into AI provider setup or development tool detection and offers a setup button to reopen the guide.
- Keeps provider credentials and dependency installation optional; the guide does not trigger downloads.

## 0.1.4 — nested visual builder operations

- Deleting a visual builder group now removes all descendants, including deeply nested components.
- Duplicating a group copies the full subtree with fresh IDs and correct parent links.
- Moving a group below one of its descendants is rejected, and sibling positions are normalized.
- Adds automated regression tests for nested delete, duplicate, and move behavior.
- Updates the v0.1.3 Windows release report with verified public asset links, sizes, checksums, and workflow results.

## 0.1.3 — AI team leader recommendation

- Adds a local heuristic that recommends a connected, enabled team leader using the request, project file extensions, and saved agent roles/instructions.
- Keeps leader choice with the user and displays limitations for separate workspace, terminal, build, and device approval workflows.
- Adds automated tests for task classification, project-language signals, custom profiles, unavailable providers, and tool limitations.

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
