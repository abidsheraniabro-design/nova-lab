# Changelog

## 0.2.1 — Isolated agent workspaces

- Every team run now works in an isolated workspace outside the project folder: a detached Git worktree when the project root is a Git repository with commits, otherwise a filtered project copy (skipping `node_modules`, build output, `.git`, `.nova`, and other dependency/cache folders). The project folder is never modified while the team works.
- The leader and workers receive the workspace as their working directory. After each work item, NOVA LAB snapshots the workspace and attributes that item's added, modified, and deleted files to it, storing a bounded line diff, file contents, size limits, and warnings in SQLite (`ai_team_item_files`, migration 7).
- Results show an **Isolated workspace** badge and a **Review N changed file(s)** panel with per-file diff previews. An **Apply to project** button appears only after the result is approved and asks for confirmation; existing files are backed up first, deletions are applied, and applied results are locked from rejection. Rejected results never touch project files.
- Timestamp-only edits with identical bytes are ignored. Changes over the item limits (512 KB per file, 40 files or 4 MB per item, binary files) are flagged and not auto-applied. Workspace paths are validated to stay inside the project and may not touch `.git`.
- Workspaces are removed when a run completes, is cancelled, or on startup after a crash; captured changes stay in SQLite for later review/apply. The release workflow now also syntax-checks `agent-workspaces.cjs`.
- Adds unit/integration tests for copy and Git-worktree isolation, per-item change capture, deletion handling, apply-with-backup, startup cleanup, diff rendering, path safety, workspace prompts, and migration 7 persistence/cascade.

## 0.2.0 — Manager AI team

- Adds 20 seeded manager agent profiles: the four original roles plus sixteen Manager AI workers, each with a configurable capacity from 1 to 5 work items per run.
- Adds a **Manager Team** workspace with a team-leader selector. The selected leader divides the request into work items; the remaining enabled, connected agents act as workers.
- Runs a real leader planning request with worker ids, roles, and capacity limits. Work items over a worker's capacity are redistributed or dropped with a warning, and a run plans at most 20 items. Work items execute one at a time through the existing serialized task queue.
- Adds persisted team runs and per-item results (`ai_team_runs`, `ai_team_items`, migration 6). Results wait for **Approve** or **Reject** by default; auto-approval happens only when the user ticks **Auto-approve completed results** before delegating.
- Adds run history, live status updates, stop-run cancellation, provider/config warnings, and tests for capacity planning, roster integrity, approval defaults, and persistence.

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
