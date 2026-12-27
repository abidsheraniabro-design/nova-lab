# Changelog

## 0.6.1 — Packaged renderer asset fix

- Fixes blank or unstyled packaged Electron renderer caused by root-absolute asset URLs under `file://`: `vite.config.ts` now sets `base: './'` and `index.html` references `./favicon.svg`.
- Adds `tests/build-config.test.ts` covering the Vite base, favicon path, and relative built asset URLs.
- Bumps version to `0.6.1`.

## 0.6.0 — Agent CLI bridge + real terminal

- Adds **Tools → Agent CLIs** (`src/AgentClis.tsx`): detects `claude`, `codex`, `opencode`, `agy`, and `dsh` on PATH via the platform resolver (`where.exe` on Windows, `which` on macOS/Linux) without launching any CLI, supports user path overrides, shows cached version metadata, checks versions on demand, tests the bridge, and stops running bridges. Overrides and version metadata live in the existing `settings` table; no schema migration is required.
- Adds `electron/agent-cli-discovery.cjs`: catalog, PATH lookup with `shell:false` and fixed arguments, Windows `.exe/.cmd/.bat/.com` ranking, canonical path validation through `electron/path-safety.cjs`, explicit approval-gated `--version` probing, Windows batch-shim wrapping via `cmd.exe /d /s /v:off /c call` with unsafe-argument rejection, and an allowlisted non-secret child environment.
- Adds `electron/agent-cli-bridge.cjs`: one long-lived child process per CLI, native approval before the first spawn (cached in memory per CLI id + canonical path + version), `shell:false`, piped stdio, newline-delimited JSON-RPC 2.0 ("Nova Agent Bridge 1.0") with `initialize`, `ping`, `chat`, `chat.delta` notifications, and `shutdown`. Requests support integer ids, per-request timeouts, external `AbortSignal` cancellation, 4 MiB frame and 1 MiB message limits, 32 pending requests per bridge, non-JSON stdout diagnostics, explicit refusal of server-initiated requests, bounded stderr, idempotent close, and process-tree termination on Windows (`taskkill.exe /T /F`) or POSIX process groups. Window close, renderer crash, and `before-quit` shut bridges down cleanly before the app exits.
- Adds distinct provider types `claude-cli`, `codex-cli`, `opencode-cli`, `agy-cli`, and `dsh-cli` while keeping the legacy one-shot `antigravity` and `opencode` providers separate. Leader and worker agents map to CLI providers through the existing `ai_agent_profiles.provider_id` column, so no migration 10 or new columns were added. AI Workspace hides endpoint/API-key fields for CLI providers (clearing any stored endpoint/credential on save), requires a successful CLI-backed connection test, and routes chat/team planning through the bridge with streamed deltas.
- Replaces the Terminal placeholder with real interactive PTY sessions using `node-pty` 1.1.0 in the main process and xterm.js 6 + Fit addon in the renderer (`src/TerminalWorkspace.tsx`, `electron/terminal-pty.cjs`). Supports PowerShell, Command Prompt, WSL (validated installed distribution), and native Bash; up to four sessions; duplicate-cwd refusal; session tabs; profile/distro/workspace selectors; resize, copy/paste, and status events. Reuses `terminal_sessions` / `terminal_logs`.
- PTY working directories are canonicalized: the project root by default, or an active agent run's worktree when selected. A symlink inside the project that resolves outside is rejected (`WORKSPACE_SYMLINK_ESCAPE`); a workspace root outside the project must belong to an active run and produces a warning-style native approval dialog. Every PTY open shows a native approval dialog with the shell command and working directory; stopping a session also asks for confirmation. Output is capped at 512 KiB in memory and a redacted 256 KiB snapshot is persisted about once per second and on exit. Live sessions are marked `interrupted` on window close, renderer crash, and app quit; stale running rows map to `interrupted` on list.
- Adds `canonicalPath`, `canonicalDirectory`, `canonicalInside`, `assertNoSymlinkEscape`, `canonicalExecutable`, `escapeRootsFor`, and `isDirectory` to `electron/path-safety.cjs`.
- Packaging: bumps version to `0.6.0`; adds runtime dependencies `node-pty@1.1.0`, `@xterm/xterm@6.0.0`, and `@xterm/addon-fit@0.11.0`; enables `node-pty` builds in `pnpm-workspace.yaml`; adds `asarUnpack: ["node_modules/node-pty/**/*"]` so native modules remain loadable from the packaged app; adds workflow `node --check` entries for `path-safety.cjs`, `agent-cli-discovery.cjs`, `agent-cli-bridge.cjs`, and `terminal-pty.cjs`; extends `scripts/windows-installer-smoke.ps1` to verify unpacked `pty.node`, `conpty.node`, and `conpty_console_list.node` before app launch.
- Adds `tests/agent-cli-discovery.test.ts` (12 tests), `tests/agent-cli-bridge.test.ts` (7 tests using a real Node.js JSON-RPC echo server plus a deterministic fake-child Windows wrapper test), and `tests/terminal-pty.test.ts` (11 tests, including real `node-pty` spawn/output/resize/exit/cleanup on the host). Host suite: 174 passed, 1 platform-specific skipped across 24 files.
- Docs: adds [docs/AGENT_CLI_BRIDGE.md](docs/AGENT_CLI_BRIDGE.md) (catalog, discovery rules, protocol, limits, error codes, compatibility caveat), README **Agent CLIs and real terminal** section, and updates CHANGELOG, RELEASE_NOTES, TESTING, KNOWN_LIMITATIONS, SECURITY, and RELEASE_REPORT.
- Windows verification: branch run [50986184517](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50986184517) and tag run [50987904885](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50987904885) passed — locked install, syntax checks, build, lint, 175 tests across 24 files (169 passed, 6 platform-specific skipped), NSIS/portable packaging, unpacked `node-pty` presence checks, installer smoke test, release publication, and asset checksum verification. An earlier branch run failed three Windows short-path assertions; fixed by switching canonicalization to native `realpath` in `a4144fd`.
- **Not verified in this environment:** real invocations of stock `claude`, `codex`, `opencode`, `agy`, or `dsh` (not installed; upstream CLIs are not verified to accept `--nova-lab-bridge`), real CLI authentication/quota flows, real `node-pty` PTY sessions inside the packaged Windows GUI (Windows CI checks unpacked native files, app start, and existing PowerShell host-shell tests), ConPTY/xterm.js resize/copy/paste on a physical Windows 11 desktop, and live provider accounts. AntiGem (`github.com/antigem/antigem`, GPL-3.0) is interface inspiration only; no code or protocol was copied.

## 0.5.2 — Update check and manual download

- Adds a lightweight, honest update check with no silent auto-update, no `electron-updater`, no installer execution, and no new runtime dependencies. The renderer adds **Tools → Updates**, showing the current version, a **Check for updates** button, and clear manual-download messaging.
- Adds `electron/update-check.cjs`: unauthenticated `GET /repos/abidsheraniabro-design/nova-lab/releases/latest` with `User-Agent: NOVA-LAB/<version>`, an 8-second timeout (AbortController plus race), and no tokens, cookies, or analytics. Parses `tag_name` after stripping `v`, compares versions with semver-safe precedence, never offers a prerelease to a stable install (a prerelease is considered only when the installed version is also a prerelease), and always returns `{ status: 'up-to-date' | 'update-available' | 'error', latestVersion, releaseUrl, assets, ... }` without throwing.
- Caches successful results in memory for 24 hours; the main process also stores the last successful result in the local settings table so app-start checks reuse it across relaunches within the same window. Errors are not cached. Manual checks force a fresh request.
- Adds narrow IPC (`update:check`, `update:open-release`) and a preload bridge (`window.nova.update.check/openRelease`). Release URLs are built from the repository and validated tag (never from response `html_url`), and `update:open-release` rejects anything except HTTPS URLs under `https://github.com/abidsheraniabro-design/nova-lab/releases` before calling `shell.openExternal`.
- Adds a one-time silent app-start check (errors ignored) with an update badge in the sidebar, and an Updates panel showing the latest version, release notes/open-download buttons, asset names/sizes, and the notice “Manual download — this app does not auto-install updates.” Up-to-date shows a short confirmation; errors show a non-blocking message with a **View releases** button.
- Adds `tests/update-check.test.ts` covering newer/same/older versions, prerelease rules, malformed JSON, invalid payloads, HTTP/network errors, stalled-request timeout, 24-hour cache skip/refresh/force, error non-caching, and the release URL allowlist/hostile `html_url` rejection with mocked fetch and no real network calls.
- Adds the workflow `node --check electron/update-check.cjs` step, README **Updates** section, known-limitations/security notes, and v0.5.2 docs. The public Windows release remains unsigned (no code-signing certificate); live API checks from the packaged app, the browser-open flow, and GUI click-through are not verified in this environment.

## 0.5.0 — Android SDK/signing and Prompt-to-App backend generation

- Adds **Android SDK & Release Signing** to the Android tab: inspects `ANDROID_SDK_ROOT`/`ANDROID_HOME`, `JAVA_HOME`, and `PATH` for platforms, build-tools, `apksigner`, `keytool`, `adb`, and `sdkmanager` (read-only; nothing is installed), verifies APK signatures with `apksigner verify --verbose --print-certs`, and signs a project APK with an existing keystore after a native approval dialog.
- Signing passes passwords only through child-process environment variables (`NOVA_LAB_KS_PASS`, `NOVA_LAB_KEY_PASS`), never in argv; scrubs captured output before returning or storing, backs up an existing signed output before replacement, verifies the signed APK ZIP header and signature, and records history in `android_signing_history` (migration 9). NOVA LAB does not create keystores. Windows batch wrappers run through `cmd.exe /d /s /v:off /c call ...` with arguments that could be expanded by cmd (`%`, quotes, control characters) rejected.
- Adds pure `electron/android-services.cjs` with SDK discovery, signing input validation, environment/argument builders, Windows batch command specs, output path derivation, secret scrubbing, and `apksigner` output parsing.
- Adds **Prompt to App · Backend Generation**: the selected Phase 3 agent returns a JSON data model for the same prompt, and `electron/backend-services.cjs` validates it (1–12 entities, 1–40 fields per entity, 120 fields total, reserved identifier rejection, snake_case normalization, documented type aliases) and deterministically generates a dependency-free local backend under `backend/` (`README.md`, `package.json`, `backend-spec.json`, `schema.sql`, `server.js`, `frontend-api.js`, `server.test.js`, `.gitignore`). The generated server uses built-in `node:http` and `node:sqlite` (Node.js 22.13+), parameterized SQL, per-field validation, 1 MiB body limits, 409 unique-constraint responses, CORS headers, and `/api/health` plus per-entity CRUD.
- Backend preview runs in the main process without writing files. **Write backend files** re-validates the spec, shows a native approval dialog listing files and target folder, writes temporary files and renames into place, backs up existing targets, and logs `approved_backend_generation` to `ai_execution_logs`.
- Adds preload bridges and TypeScript types, UI cards mounted in the Prompt to App and Android tabs, `node --check` entries in the Windows release workflow, and tests covering SDK inspection, signing helpers/parsers/secret scrubbing, backend spec validation, deterministic generation, real SQLite CRUD, and the generated `node --test` suite.

## 0.4.0 — Git/GitHub hub and live dashboard

- Adds the **GitHub** source-control workspace for active projects: repository detection at the project root, `git init`, staged/unstaged/untracked/conflicted groups, read-only diffs with truncation, stage/unstage, conflicted-file staging to mark resolved, commits with validated messages, recent history, local branch listing/creation/switching, remote listing, fast-forward pulls, and pushes that set upstream.
- Adds **GitHub CLI** integration through the installed `gh` executable: auth status parsed for host/account/scopes without storing or exposing tokens, linked repository summary, open pull requests, open issues, releases, and approval-gated pull request creation with optional draft/base/head fields.
- Every Git or GitHub mutation opens a native confirmation dialog showing the exact command and working directory. Git runs with `shell:false`, disabled terminal prompts, bounded output/timeouts, and project-relative path validation that rejects traversal, absolute/drive paths, and `.git` metadata. Read-only status/list operations run without a dialog.
- Adds `electron/git-services.cjs` for pure and process helpers: bounded `runProcess`, Git/GitHub environments, porcelain/log/branch/remote parsing, GitHub JSON parsers, and branch/commit/path validators. Adds `electron/dashboard-services.cjs` for project/agent/tool/Ollama summaries and a bounded, deduplicated activity feed.
- Turns **Dashboard** into live local metrics: active/total/archived projects, manager agent totals and connected counts, installed/missing development tools, Ollama status/models, Git version, GitHub CLI state, ADB devices, and terminal sessions/history, plus activity from projects, team runs, AI tasks, Android builds, Linux commands, execution logs, and terminal logs. Auto-refreshes every 20 seconds while visible, supports manual refresh and last-updated/error display, and caches tool/GitHub auth scans for 60 seconds and ADB for 30 seconds.
- Adds unit and integration tests for Git/GitHub parsers, path/branch/message validation, process output caps/timeouts, real temporary-repository Git output, dashboard summaries, and activity deduplication/ordering. The Windows release workflow syntax-checks both new service modules.

## 0.3.0 — Visual Builder 2.0

- Adds reusable component definitions stored per project (migration 8, `visual_builder_definitions` with unique per-project names and project cascade). Select a layer subtree to save it as a definition, insert instances from the library, update a definition from a new selection so existing instances change, or delete a definition while existing instances remain as clearly labeled missing placeholders until removed. Nested reusable instances inside a definition are flattened into self-contained primitive nodes on save.
- Adds multi-screen navigation: buttons can target another screen through a **Navigate to** property. Generated React/React Native app code maps screen IDs to indexes and wires `onNavigate`/`setActive`; generated single-screen code accepts an `onNavigate` prop only when a target resolves. Stale or self-referencing targets are ignored.
- Adds responsive breakpoints with editable default widths (mobile 390, tablet 768, desktop 1024; 1–4 breakpoints between 240 and 1600 px). Each primitive node can store per-breakpoint width, height, and hidden overrides; resizing on the canvas writes to the active breakpoint. Generated web code emits bounded media queries with `!important` overrides, while generated React Native code uses `useWindowDimensions()` conditional style spreads.
- Adds project image asset binding for image components: the main process lists image files in the project folder (bounded scan, skips protected/hidden/symlink directories), previews regular files up to 2 MB as data URLs, and imports a user-chosen regular image up to 5 MB into `assets/` after confirmation with collision-safe filenames. Imported assets are logged in execution history.
- Extracts pure builder logic into `electron/builder-services.cjs` (re-exported by `phase4-services.cjs`) with validation, expansion limits (5,000 resolved nodes, 40 screens, 500 components, 12 KB component props, 200-node/200 KB definitions), parent-first persistence ordering, and syntax-tested code generation.
- Adds a debounced, serialized save queue (`src/builder-save-queue.ts`) that replaces stale pending edits, flushes on screen/framework/toolbar actions, project changes, tab unmount, visibility change, `pagehide`, and `beforeunload`, and does not let a slow save overtake a later flush. Adds migrations/columns for screen positions and responsive overrides.
- Adds tests for breakpoint/responsive normalization, definition normalization/expansion/nesting caps, navigable React and React Native code generation, responsive media queries and native viewport spreads, parent-first ordering, asset helpers, save queue debounce/serialization/flush/error/cancel behavior, responsive/clone design-state actions, and migration 8 defaults/constraints/cascade.

## 0.2.1 — Isolated agent workspaces

- Every team run now works in an isolated workspace outside the project folder: a detached Git worktree when the project root is a Git repository with commits, otherwise a filtered project copy (skipping `node_modules`, build output, `.git`, `.nova`, and other dependency/cache folders). The project folder is never modified while the team works.
- The leader and workers receive the workspace as their working directory. After each work item, NOVA LAB snapshots the workspace and attributes that item's added, modified, and deleted files to it, storing a bounded line diff, file contents, size limits, and warnings in SQLite (`ai_team_item_files`, migration 7).
- Results show an **Isolated workspace** badge and a **Review N changed file(s)** panel with per-file diff previews. An **Apply to project** button appears only after the result is approved and asks for confirmation; existing files are backed up first, deletions are applied, and applied results are locked from rejection. Rejected results never touch project files.
- Timestamp-only or line-ending-only edits are ignored. Changes over the item limits (512 KB per file, 40 files or 4 MB per item, binary files) are flagged and not auto-applied. Workspace paths are validated to stay inside the project and may not touch `.git`.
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
