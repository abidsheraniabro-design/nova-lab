# Security and approval model

## Credentials

Provider keys enter the sandboxed renderer through a password input and cross a narrow context-isolated preload IPC call. Electron main encrypts them with `safeStorage` and stores only encrypted bytes in the SQLite provider record. Keys are not returned by provider listing or sent into renderer events. NOVA LAB refuses to save a key when safe storage is unavailable. Deleting a provider deletes its encrypted credential. Do not paste keys into chat, project memory, or source files.

## Project context and external providers

No project files are shared by default. A user must enable sharing and select paths for each request. The main process limits paths to the selected project, filters known secret patterns and generated directories, and applies file and context size limits. These checks reduce accidental sharing but cannot detect every secret. Review selected files and the provider's data handling terms before sending.

## AI changes and execution

Conversation outputs do not directly call filesystem or shell tools. Code Studio previews an AI-proposed full-file replacement. A native approval dialog gates the write, and an existing target is backed up first. Project path traversal and external symlinks are rejected. File deletion and provider/model removal also require confirmation. The terminal remains a separate Phase 2 feature and asks approval for the exact command; approval is not an OS sandbox.

The Antigravity/OpenCode adapters start documented CLI commands using `spawn` with `shell:false` and a project working directory. CLI processes execute with the user's OS permissions and may have their own provider permissions. Review the CLI's authentication and trust settings before connecting it.

## Logs and limits

Task text/output and action summaries persist locally in SQLite. Provider keys are not intentionally logged, and known key patterns in HTTP error text are redacted. Avoid putting secrets in prompts because prompts may be persisted and may be sent to a cloud provider. Backups include prior file contents and must be protected like source code. Local app data and projects inherit the current OS account's filesystem protections.

Security guarantees are limited by Electron/OS behavior and the current implementation. Windows DPAPI and GUI approval flows require actual Windows testing, which was unavailable in the Phase 3 development environment.

## Phase 4 system and build operations

WSL, ADB, environment and Gradle calls use fixed executable names and argument arrays with `shell:false`. Persistent terminal commands are sent only to a registered project shell after a native approval dialog; they run with the current user's OS permissions and are not OS-sandboxed. Destructive/elevated patterns receive a warning label. NOVA LAB never injects `sudo` into a command, though a user can type it and must approve it. Stored terminal command/output history is bounded and redacts common credential assignments and Bearer tokens; this pattern-based redaction is not a guarantee against every secret format. Package changes and WSL unregister have separate confirmation dialogs.

Gradle release builds use the project's existing signing configuration. Standalone APK signing (Phase 8) accepts passwords only in the renderer form for the current action, passes them to `apksigner` solely through child-process environment variables, never stores or logs them, and scrubs them from captured output. NOVA LAB does not create or manage keystores. APK install/uninstall operations require a selected device and confirmation. Wi-Fi ADB connects only to the address entered by the user. Preview commands are confirmed and run in the selected project directory, but the dev server itself is project code and runs with the user's account permissions.

Hardware metrics are local and opt-in by metric. NVIDIA telemetry invokes `nvidia-smi` with a fixed query; no GPU settings or firmware controls are exposed. WSL operations are Windows-only. WinGet may request its own operating-system approval; NOVA LAB does not suppress or bypass it. See [Phase 4 report](PHASE_4_REPORT.md) for untested platform boundaries.


## Phase 7 Git, GitHub, and dashboard operations

Git commands run through a main-process process runner with `spawn` and `shell:false`, no terminal prompts (`GIT_TERMINAL_PROMPT=0`, plus `GH_PROMPT_DISABLED=1` for `gh`), bounded stdout/stderr capture, and timeouts. Every mutating action (init, stage/unstage, commit, branch create/switch, pull, push, create pull request) requires a native cancel-default confirmation dialog showing the exact command and working directory; read-only status/log/branch/remote/diff/list calls do not. Project roots are resolved with `fs.realpath`, must be the repository's top level, and renderer-supplied paths are validated as project-relative with traversal, absolute/drive paths, null bytes, and `.git` metadata rejected. Git hooks configured in a repository still execute with the user's OS permissions during commit/push; review hooks in untrusted repositories before using the hub.

GitHub access uses the installed `gh` CLI's own authenticated session. NOVA LAB parses `gh auth status` only for host, account, and token scopes; the token and host credential file are never read, returned, or stored. Pull request creation shows the full `gh pr create` arguments for approval. GitHub links are opened externally only for `https://` URLs.

The dashboard reads local SQLite data, local process/PATH detection, Ollama's loopback API, ADB device output, and the GitHub CLI status cache. It sends no telemetry. Activity entries can include project names, commands/descriptions, and Git/GitHub action labels already stored locally; avoid putting secrets in commit messages, task descriptions, or terminal commands.

## Phase 8 signing and backend generation operations

APK signing never places keystore or key passwords in process arguments. The approval dialog displays the command with `env:` references, the working directory, and the output path; passwords travel only in `NOVA_LAB_KS_PASS`/`NOVA_LAB_KEY_PASS` in the spawned `apksigner` process environment. Signing inputs must resolve inside the project (`.apk` files with a ZIP header) and keystore files must exist with a keystore extension and be at most 5 MB. Captured stdout/stderr and stored history have the supplied passwords replaced with `[REDACTED]`; the password fields are cleared after each attempt. Existing signed outputs are backed up before replacement. On Windows, `.bat`/`.cmd` wrappers run through `cmd.exe /d /s /v:off /c call ...`; arguments containing `%`, quotes, or control characters are rejected so cmd cannot expand the password environment variables into the command line. Signing and verification require a local Android SDK Build-Tools `apksigner`; NOVA LAB does not install it.

Prompt-to-App backend generation parses agent answers as JSON and validates entity/field names and types before code generation. The main process re-validates the normalized spec and regenerates every file during export; renderer-provided file content is ignored. All generated files stay under the project's `backend/` folder, which must not be a symlink resolving outside the project, and existing files are backed up first. Generated SQL uses bound parameters and identifier names restricted to validated snake_case. The generated local API has no authentication, enables permissive CORS for local use, caps JSON bodies at 1 MiB, and should not be exposed to untrusted networks. The prompt itself is sent to the user's configured provider and may be persisted in conversation/task logs like other AI requests; do not put secrets in it.

## Update check

Update checks send one unauthenticated `GET` to `https://api.github.com/repos/abidsheraniabro-design/nova-lab/releases/latest` with a `User-Agent` header and an 8-second timeout; no account, token, cookie, or analytics is attached. `update:open-release` accepts only HTTPS URLs on `github.com` under `/abidsheraniabro-design/nova-lab/releases` (or no URL, which opens that releases page), and release links are built from the fixed repository and validated tag rather than trusting `html_url` from the response. The main process calls `shell.openExternal` only after that check. Results contain only public release metadata and are cached in memory for 24 hours; the last successful result is also stored in the local settings table. No installer or update is downloaded or executed.
