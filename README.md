# NOVA LAB

**New Generation Developers — Build Apps. Fix Bugs. Ship Anywhere.**

NOVA LAB is an early-stage, local-first desktop development workspace. It includes project management, a Monaco code studio, a serialized AI engine, a visual app builder, Linux/WSL tooling, Android SDK/build helpers with approval-gated APK signing and verification, Prompt-to-App SQLite backend generation, a 20-agent Manager AI team that works in isolated Git-worktree or copy workspaces with reviewable, approval-gated file results, a Git/GitHub source-control hub, a live local dashboard, Agent CLI discovery with a native bridge, an interactive xterm.js/node-pty terminal, and a manual-download update checker that never installs updates silently.

## Phase 2 features

- SQLite WASM database stored in Electron user data for projects, preferences, per-project editor settings, and terminal logs.
- Project create, import, open, rename, duplicate, archive/restore, search, and delete. Deleting registry entries preserves files unless the user explicitly checks the separate Recycle Bin option.
- File explorer with create, rename, move, and confirmation-gated delete actions.
- Locally bundled Monaco editor with tabs, language highlighting, search, Ctrl+S, and debounced auto-save.
- Backups of existing files before editor writes, with a recovery screen and 20-snapshot per-project retention.
- Integrated command terminal with an exact-command approval dialog and persisted execution logs.
- Interactive **Terminal** workspace with real PTY sessions through `node-pty` and xterm.js for Windows PowerShell, Command Prompt, WSL, and native Linux Bash. Opening a session requires a native approval dialog; PTY input then goes directly to the shell without per-command prompts. Up to four sessions can run at once, each tied to the project root or an active agent workspace. Output is bounded in memory and the latest redacted snapshot is persisted in `terminal_logs`. Restarting the app interrupts live shells. Legacy approval-gated one-shot command logs remain available in Code Studio.
- Persistent theme preference, project briefs, and per-project editor tab/selection state.
- Monaco loads only when Code Studio opens. Its bundled worker and language assets work without a network connection.

## Phase 3 AI engine

- Four persistent role profiles: Google Antigravity, Claude, DeepSeek, and ChatGPT. These names are roles, not bundled model access; configure each with a supported provider, model, and account credentials or local service.
- Real OpenAI Responses, Anthropic Messages, DeepSeek/OpenAI-compatible chat-completions, Gemini, and Ollama adapters. Cloud provider access may require separate paid API usage. API keys are encrypted through Electron `safeStorage`; keys are not returned to the renderer.
- Connection indicators become connected only after an actual provider test. Cloud tests for HTTP providers query model metadata; CLI providers require a user-approved small real request. Tests in this repository use mocked HTTP and do not require provider credentials.
- Project conversations, messages, tasks, task events, agent profiles, provider configuration, project memory, approval records, and execution logs persist in SQLite migrations without replacing existing workspace data.
- Context sharing is off by default. The user selects files and confirms sharing; `.env`, key/certificate files, common secret values, generated folders, and oversized files are excluded. Approved project memory is only included with that opt-in.
- AI code suggestions in Code Studio are shown as a preview. Applying a suggestion requires a native approval dialog and creates a file recovery snapshot first.
- Ollama status/model list, model pull progress, unload, and confirmed removal use the local Ollama API. Google Antigravity (`agy`) and OpenCode one-shot CLI integrations are optional; they are detected on PATH and run without a shell through an explicit project working directory. v0.6.0 also adds **Agent CLIs** (Claude Code, Codex, OpenCode, Antigravity, DeepSeek Harness) as bridge-backed provider types; see [Agent CLIs and real terminal](#agent-clis-and-real-terminal).
- Multi-agent requests run sequentially with a queue limit of one. The user selects a team leader; a local heuristic recommends among enabled profiles with verified provider connections using the request, project file extensions, and profile responsibilities. The recommendation explains why and calls out terminal/device actions that still use separate approval-based workflows. It does not measure model quality, decompose tasks, isolate agents in worktrees, or integrate/merge code. AI providers do not directly write files or run terminal commands through the conversation path.

See [provider setup](docs/AI_PROVIDERS.md), [Ollama setup](docs/OLLAMA_SETUP.md), [security model](docs/SECURITY.md), and the [Phase 3 report](docs/PHASE_3_REPORT.md).

## Phase 4 workspaces

- Visual Builder stores screens and nested component groups in SQLite; supports drag/drop into groups, recursive layer browsing, pointer resize handles, dimension/spacing controls, ordering, duplicate/delete, and undo/redo; and generates React and React Native source only after a native approval prompt. Visual Builder 2.0 adds reusable component definitions with instance update/delete handling, multi-screen button navigation, responsive breakpoint overrides (mobile 390 / tablet 768 / desktop 1024 px defaults, editable), project image asset binding/import/preview, and a debounced, serialized save queue that flushes pending edits on tab/project/visibility/unload transitions.
- Prompt to App asks a configured Phase 3 agent for multiple screen schemas and generates a navigable React or React Native source file from the saved designs. Screen backgrounds persist in SQLite. Generated output still needs user review and approved export. Phase 8 adds Prompt-to-App backend generation; dependency installation and automatic execution of generated tests are not included.
- Live Preview starts the selected project's actual `pnpm dev` or `npm run dev` process with a native approval prompt and displays localhost in an iframe. React Native/Expo QR preview is not included.
- Android Device Manager calls a locally installed ADB, lists authorized/unauthorized devices, reads model/version/resolution when permitted, supports TCP connect, install, logcat, restart, and confirmed uninstall. Wireless pairing UI and ADB/SDK installation are not included.
- APK Builder runs an existing project's Gradle wrapper after approval and marks success only if Gradle exits successfully and a ZIP/APK signature header exists at the expected output path.
- Linux Terminal uses actual WSL2 on Windows and explicitly reports WSL as unsupported on non-Windows. On Linux hosts it uses the host bash. Each command shows a native approval dialog; elevated/destructive patterns are called out. WSL distro install/unregister uses WSL's CLI and explicit confirmation.
- Hardware Monitor samples OS CPU, RAM, and storage telemetry only when enabled. On Windows, NVIDIA GPU/VRAM/temperature data is read from `nvidia-smi` when present. Unsupported GPU/fan data shows unavailable. The floating meter is a separate NOVA LAB window.
- Environment detection queries local executables. On Windows, a small WinGet catalog supports install/update/uninstall with native approval. WinGet is responsible for repository manifests and signatures. NOVA LAB does not report exact download/install sizes because the current query does not return trustworthy exact sizes.

Phase 4 support limits and platform testing are documented in [Phase 4 report](docs/PHASE_4_REPORT.md).

## Phase 5 Manager AI team

- Ships 20 seeded manager agent profiles: the four original roles plus sixteen Manager AI workers. Open **AI Team → Manager Team**.
- Select one connected manager as team leader from the dropdown. Every other enabled, connected manager is a worker; each worker has a capacity of 1–5 work items per run.
- Delegating sends one planning request to the selected leader with the request, worker roles, and capacities. The leader returns structured work items; items are validated, capped at 20 per run, redistributed when a worker's capacity is exceeded, and executed one at a time through the serialized queue.
- Completed results wait for **Approve** or **Reject** by default. **Auto-approve completed results** is off by default and must be ticked before delegating to approve completed items automatically; an auto-approved result can still be rejected afterwards.
- Team runs, work items, outputs, and decisions persist in SQLite (migration 6). Includes run history, live status, cancellation, and provider/config warnings.

See [manager team guide](docs/MANAGER_TEAM.md) and [known limitations](docs/KNOWN_LIMITATIONS.md).

## Phase 6 Isolated agent workspaces

- Every team run creates one isolated workspace outside the project folder: a detached Git worktree when the project root is a Git repository with commits, otherwise a filtered project copy (dependencies, build output, `.git`, and `.nova` are skipped).
- The leader and all workers run with the workspace as their working directory. The project folder itself is not modified while the team works.
- After each work item, NOVA LAB snapshots the workspace, attributes that item's added, modified, and deleted files to it, and stores a bounded line diff, file contents, and size limits in SQLite (migration 7). Changes larger than 512 KB, binary files, or more than 40 files per item are flagged instead of being silently applied.
- Workspace directories are removed when the run finishes, is cancelled, or on next launch after a crash. Captured changes stay in SQLite for review.
- Files are written to the project only after the result is **approved** and the user clicks **Apply to project** and confirms a dialog. Existing files are backed up first. Deleted files are removed. Applied results are locked from rejection.
- CLI-backed agents (the one-shot Antigravity/OpenCode providers and the bridge-backed Agent CLI provider types) can read and edit files inside the workspace when their CLI supports that. API-only agents return text results and produce no file changes.

See [manager team guide](docs/MANAGER_TEAM.md) and [known limitations](docs/KNOWN_LIMITATIONS.md).

## Phase 7 Git/GitHub source control and live dashboard

- **GitHub → Source control hub:** choose an active project to see real repository status from local Git: staged, unstaged, untracked, renamed, and conflicted files, plus a read-only diff viewer. Initialize a repository, stage/unstage files, mark resolved conflicts, commit staged changes, browse history and branches, create/switch local branches, list remotes, fast-forward pull, and push with upstream setup.
- **GitHub CLI integration:** reads sign-in state, linked repository details, open pull requests, open issues, and releases through an installed, authenticated `gh` CLI. Tokens are never stored or shown. Pull request creation sends `gh pr create` only after a native confirmation dialog.
- **Approval-gated Git operations:** every staging, commit, init, branch, pull, push, or pull-request action opens a native dialog showing the exact command and working directory first. Git runs with `spawn(..., { shell:false })`, terminal prompts disabled, bounded output, timeouts, and validated project-relative paths (no traversal or `.git` metadata).
- **Live dashboard:** replaces placeholder cards with real local metrics for projects, manager agents, detected development tools, Ollama, Git, GitHub CLI, ADB devices, and terminal sessions/history, plus a recent activity feed built from SQLite project, team, task, build, Linux, execution-log, and terminal records. Refreshes every 20 seconds while visible, keeps the last snapshot on failure, and supports manual refresh.

See [Git, GitHub, and live dashboard guide](docs/GIT_SOURCE_CONTROL.md), [security model](docs/SECURITY.md), and [known limitations](docs/KNOWN_LIMITATIONS.md).

## Phase 8 Android SDK/signing and backend generation

- **Android SDK status:** reads `ANDROID_SDK_ROOT` / `ANDROID_HOME`, `JAVA_HOME`, and `PATH` to report detected platforms, build-tools versions, and the local paths for `apksigner`, `keytool`, `adb`, and `sdkmanager`. Nothing is downloaded or installed by this panel.
- **APK signature verification:** select an APK inside the project and run `apksigner verify --verbose --print-certs` read-only to show verified status, signing schemes (v1–v4), signer certificate DN, SHA-256 digest, key algorithm, and key size.
- **Approval-gated release signing:** choose an existing keystore (`.jks`, `.keystore`, `.p12`, `.pfx`, or `.bks`) and key alias, enter the keystore and optional key password for the session only, and confirm a native dialog showing the exact command, environment variable references, working directory, and output path. Signing runs `apksigner sign --ks-pass env:NOVA_LAB_KS_PASS --key-pass env:NOVA_LAB_KEY_PASS ...` and writes `<name>-signed.apk` next to the source APK; existing output files are backed up first. Passwords are passed only through child-process environment variables, are never stored in SQLite, logs, or command arguments, and are scrubbed from captured output. NOVA LAB does not create or manage keystores.
- **Signed APK verification and history:** after signing, the output is checked for a ZIP/APK header and verified with `apksigner verify`. Signing attempts record source APK, signed APK, alias, keystore file name, status, scrubbed command/output, verification result, certificate SHA-256, and duration in `android_signing_history` (migration 9).
- **Prompt-to-App backend generation:** asks the selected agent for a JSON data model based on the same prompt, then deterministically generates a dependency-free local backend under `backend/`: `README.md`, `package.json`, `backend-spec.json`, `schema.sql`, `server.js`, `frontend-api.js`, `server.test.js`, and `.gitignore`. The generated Node.js server uses built-in `node:http` and `node:sqlite` (Node.js 22.13+), exposes `/api/health` plus list/get/create/update/delete endpoints per entity with parameterized SQL and validation, caps JSON bodies at 1 MiB, returns 409 for unique conflicts, and includes a generated `node --test` suite. Preview never writes files; **Write backend files** re-validates the spec in the main process, shows a native approval dialog listing every file and target folder, backs up replaced files, and logs the approved generation. The generated API has no authentication and is not started automatically.

See [Android build and signing guide](docs/ANDROID_BUILD.md), [backend generation guide](docs/BACKEND_GENERATION.md), [security model](docs/SECURITY.md), and [known limitations](docs/KNOWN_LIMITATIONS.md).

## Agent CLIs and real terminal

### Agent CLIs

- **Tools → Agent CLIs** detects installed agent CLIs on PATH without launching them: Claude Code (`claude`), OpenAI Codex CLI (`codex`), OpenCode (`opencode`), Antigravity CLI (`agy`), and DeepSeek Harness CLI (`dsh`). On Windows it uses `where.exe`; on macOS/Linux it uses `which`. Detection runs with `shell:false` and only asks the resolver where a binary is.
- **You must install these CLIs yourself.** NOVA LAB does not bundle, download, install, or authenticate any of them. They are separate third-party tools with their own licenses, accounts, settings, and usage costs. Stock upstream CLIs were not present in the build environment and are not verified to implement NOVA LAB's bridge protocol (see below).
- **Path overrides:** each CLI card can store an absolute override path, canonicalized through `electron/path-safety.cjs`. Symlink escapes and relative paths are rejected. Overrides and cached version strings are stored in the existing `settings` table; no schema migration is needed.
- **Approval-gated version check:** **Check version** runs only `<binary> --version` after a native approval dialog. The version is cached per canonical binary path.
- **One long-lived bridge process per CLI:** connecting, testing, or using a CLI provider opens a native approval dialog showing the canonical binary path, version, and fixed `--nova-lab-bridge` argument. The process runs with `shell:false`, a sanitized environment (no provider API keys or tokens), and newline-delimited JSON-RPC 2.0 over stdin/stdout. Approval is remembered for the app session by CLI id, path, and version. Timeouts and cancellations dispose the process; app quit, window close, and renderer crash shut it down cleanly.
- **Provider mapping:** the catalog maps to distinct provider types `claude-cli`, `codex-cli`, `opencode-cli`, `agy-cli`, and `dsh-cli` in the existing `ai_providers` table. Leader and worker agents keep using `ai_agent_profiles.provider_id`, so no migration 10 or new columns were required. In **AI Workspace → Providers**, CLI providers hide the endpoint and API-key fields and require a successful connection test (a real small CLI request) before use. Existing `antigravity` and `opencode` one-shot providers remain separate.
- **Protocol:** the "Nova Agent Bridge 1.0" contract (`initialize`, `ping`, `chat`, `chat.delta` notifications, `shutdown`, framing and limits, error codes) is documented in [docs/AGENT_CLI_BRIDGE.md](docs/AGENT_CLI_BRIDGE.md).
- **Attribution:** this work was inspired at the interface level by AntiGem (`github.com/antigem/antigem`, GPL-3.0). AntiGem is not a dependency, no AntiGem code or protocol was copied, and NOVA LAB remains MIT-licensed.

### Real terminal

- **Terminal** now opens interactive PTY sessions instead of the previous command-only placeholder. It uses `node-pty` in the Electron main process with xterm.js 6 and the Fit addon in the renderer, and reuses the existing `terminal_sessions` and `terminal_logs` tables.
- Supported profiles are Windows PowerShell, Command Prompt, WSL (an installed distribution chosen from `wsl --list --verbose`), and native Bash on macOS/Linux. Up to four PTY sessions can be active at once, and a second session for the same working directory is refused.
- Every open shows a native approval dialog with the exact shell command and canonical working directory (warning style when the directory is outside the project root). After that, keystrokes go directly to the shell with no per-command approval; the PTY is not an OS sandbox.
- The working directory is the project root, or an active agent run's isolated worktree when that workspace is selected from the Terminal workspace selector. Workspace roots are canonicalized; a symlink inside the project that resolves outside is rejected with a warning, and an active workspace outside the project root is clearly marked as such.
- Output is streamed live, capped at 512 KiB in memory, and a redacted snapshot of the latest 256 KiB is persisted about once per second and on exit. Closing a window, a renderer crash, or app quit marks shells `interrupted`; stale `running` sessions are shown as `interrupted` after restart.
- **Not verified in this environment:** a real PTY session inside the packaged Windows GUI (`node-pty` is unpacked and the Windows smoke test verifies its presence, and host tests spawn real PTYs, but Windows ConPTY/xterm.js interaction is user-side verification), and real terminal resize/copy/paste behavior on a physical Windows 11 desktop.

## Updates

- **No silent auto-update.** NOVA LAB does not bundle `electron-updater`, download installers in the background, or install anything on its own. There is no code-signing certificate configured yet, so the Windows installer and portable executable are unsigned and Windows may show an unknown publisher warning.
- **Update check:** open **Tools → Updates** and press **Check for updates**. The main process sends one unauthenticated `GET https://api.github.com/repos/abidsheraniabro-design/nova-lab/releases/latest` request with a `User-Agent: NOVA-LAB/<version>` header and an 8-second timeout. No account, token, cookie, or analytics is sent.
- **One check at start:** the app also runs that check once when it starts (silently; start-up errors are ignored and never interrupt the workspace). Successful results are cached in memory for 24 hours, and the last successful result is stored locally in the app settings so relaunches within 24 hours reuse it instead of checking again. Errors are not cached, and the **Check for updates** button forces a fresh request. Switching views or reopening Updates never re-checks on its own.
- **Version rule:** release tags are compared as semantic versions after stripping a leading `v`. A prerelease tag is never offered to a stable install, even when its numeric core is higher (for example `0.6.0-beta.1` is not offered to `0.5.2`). Prereleases are compared with standard semver precedence only when the installed version is also a prerelease.
- **Manual download:** when a newer version exists, Updates shows the latest version, the release notes on GitHub, available asset names/sizes, and the notice **“Manual download — this app does not auto-install updates.”** The **Open download page** and **Release notes** buttons ask the main process to open the release page in the default browser. The main process accepts only HTTPS URLs under `https://github.com/abidsheraniabro-design/nova-lab/releases`; release URLs are built from the repository and validated tag rather than trusting `html_url` from the API response. If a check fails, the panel shows a non-blocking message and a **View releases** button that opens `https://github.com/abidsheraniabro-design/nova-lab/releases`.
- **Verify your download:** download the installer or portable EXE manually from [GitHub Releases](https://github.com/abidsheraniabro-design/nova-lab/releases), then compare its SHA-256 hash with the `SHA256SUMS.txt` asset attached to that same release before running it.
- **Not verified in this environment:** the update-check module, URL allowlist, IPC wiring, and caching are covered by automated tests with mocked fetch responses and fixture payloads (no real network calls). A live GitHub Releases API check from the packaged Windows Electron app, the `shell.openExternal` browser-open flow, and the GUI update badge/panel interaction require user-side verification on Windows. See [known limitations](docs/KNOWN_LIMITATIONS.md) and [security model](docs/SECURITY.md).

## Windows release workflow

The Windows x64 release pipeline runs on a genuine `windows-latest` GitHub Actions runner. It installs from the locked pnpm file, runs syntax checks/build/lint/tests, packages NSIS and portable EXEs, smoke-installs and starts the app, confirms the unpacked `node-pty` native modules are present, calculates SHA256 files, and uploads workflow artifacts. The published [v0.6.0 Windows release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0) includes a setup installer, portable app, and checksum file; its branch and tag workflows ran 175 tests across 24 files (169 passed, 6 platform-specific skipped on Windows), verified the unpacked `node-pty` native files, smoke-tested install/start/uninstall, downloaded the public assets, and verified their checksums. The [release report](docs/RELEASE_REPORT.md) records exact asset sizes and SHA256 digests and the honest list of unverified items. See [Windows build instructions](docs/BUILDING_WINDOWS.md) and [known limitations](docs/KNOWN_LIMITATIONS.md).

Fresh user profiles show a local first-launch guide before the AI workspace. It reports operating-system, CPU, and RAM basics, links to provider setup and environment detection, and does not download tools automatically. Users can reopen it with the top-bar Setup button. A local project can be created without configuring a provider; cloud agents remain unavailable until an official provider connection test succeeds. ChatGPT subscriptions do not include OpenAI API billing, and third-party CLI access depends on the provider's official supported workflow.

## Requirements

- Node.js 22.13 or newer (generated backends use the built-in `node:sqlite` module).
- pnpm.
- Windows 11 x64 (or a supported Linux desktop environment) to run the intended desktop application. GitHub Actions provides Windows x64 build, test, basic installer smoke coverage, and an unpacked `node-pty` file check; screen-by-screen GUI, real Windows PTY behavior, and user-data upgrade behavior have not been tested on a physical laptop.
- Optional: separately installed and authenticated agent CLIs (Claude Code, Codex, OpenCode, Antigravity, DeepSeek Harness) only if you want to use the Agent CLI bridge features.

## Development

```sh
pnpm install
pnpm dev
```

## Verification

```sh
pnpm build
pnpm lint
pnpm test
```

## Windows installer

On Windows x64, build the NSIS setup file with:

```sh
pnpm desktop:win
```

The output is written to `release/`. The published Windows build was produced and smoke-tested by GitHub Actions; this local Android/Linux environment cannot execute the Windows builder.

For a manual update, download the latest installer or portable EXE from the [Updates](#updates) panel or GitHub Releases and verify it against that release's `SHA256SUMS.txt`.

## Security and storage notes

The renderer has no Node integration and uses a frozen preload API. Terminal commands run with the current user's OS permissions after a native per-command approval dialog; approval does not create an OS sandbox. File backups cover existing files before editor saves, not files changed by external commands. See [architecture](docs/ARCHITECTURE.md) and [testing report](docs/TESTING.md) for details.

## Current limitations

Provider code paths are exercised with mocked responses; real provider credentials and service accounts were not available for end-to-end verification. Antigravity/OpenCode require their separately installed CLI and configured accounts. Bug Doctor sends supplied diagnostics to a configured agent and displays its analysis; it does not claim fixes until a user applies a proposed change and independently runs verification. The source-control hub does not merge, rebase, stash, clone, or auto-resolve conflicts; GitHub writes require an authenticated `gh` CLI and previously pushed branches. The update checker only reports newer GitHub Releases and opens the release page for manual download — it does not download or install updates, verify installer signatures, or perform delta updates; a live API check from the packaged Windows app, the browser-open flow, and the GUI update notification have not been verified in this environment. Agent CLI discovery and the JSON-RPC bridge are covered by automated tests with mocked PATH resolvers and a fake JSON-RPC echo server; stock third-party CLIs, real CLI invocations, real CLI authentication flows, and whether upstream CLIs implement the `--nova-lab-bridge` protocol have not been verified. Real PTY behavior in the packaged Windows GUI (ConPTY via xterm.js) has not been verified; host tests spawn real PTYs on Android/Linux, and Windows CI only checks packaged native files and app startup. Do not run untrusted commands in a PTY; after opening, keyboard input is not individually approval-gated. The full master scope remains incomplete: parallel multi-agent execution and automatic merge/conflict resolution, EAS/Expo workflows, backend generation beyond the local zero-dependency SQLite CRUD API (no authentication, relations, migrations, or deployment), Android SDK/tool installation and keystore creation, advanced visual-builder requirements beyond the implemented reusable components/navigation/responsive/assets set, GPU telemetry beyond NVIDIA, screenshot-to-code, and physical-device Windows GUI/upgrade verification are not delivered. Real Android SDK/`apksigner` signing, live provider accounts, and GitHub writes remain dependent on the user's environment and were not available for local end-to-end checks. See [known limitations](docs/KNOWN_LIMITATIONS.md).

## License

MIT. See [LICENSE](LICENSE).
