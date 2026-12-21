# Architecture

## Phase 1 and 2

- **Renderer:** React + TypeScript + Vite. Dashboard and project manager are available offline. Monaco is loaded only when Code Studio opens; its workers and language assets are bundled locally.
- **Desktop shell:** Electron main process in `electron/main.cjs`. Context isolation is on, Node integration is off, and the renderer is sandboxed.
- **Preload:** `electron/preload.cjs` exposes a frozen, typed surface of narrow project, settings, file, backup, terminal, and folder-dialog methods. It does not expose Node APIs or unrestricted filesystem methods.
- **Database:** SQLite compiled to WebAssembly by `sql.js`, stored as `nova.sqlite` in Electron's per-user application data directory. Writes export to a temporary file and rename into place. Tables store projects, global settings, per-project settings, and terminal history.
- **Projects:** New projects live under `Documents/NOVA LAB/Projects`. Import registers an existing folder without copying it. Folder actions run in the main process. File paths are checked against the real project root; symlink traversal outside the project is rejected.
- **Editor:** Monaco is lazy-loaded, with a 2 MB per-file editor limit, automatic layout, built-in Ctrl+F, Ctrl+S, and a 650 ms auto-save. Existing files are snapshotted before overwrite. The last 20 edited-file snapshots per project are retained under application data.
- **Terminal:** Commands execute in the selected project root under the current OS user. The main process presents a native confirmation dialog showing the exact command and working directory before it starts a shell. Output, command, exit code, and time are recorded in SQLite.
- **Theme and configuration:** The light/dark preference is stored in SQLite and remains compatible with the Phase 1 browser preference. Project editor tabs and selected file are stored in per-project settings. Phase 1 project briefs remain persisted.
- **Packaging:** electron-builder remains configured for Windows x64 NSIS. The application and Monaco assets are bundled; no CDN is needed for editing.

## Phase 3 AI engine

- **Database migration:** `electron/database.cjs` applies numbered transactions. Migration 2 creates provider, profile, conversation, message, task/event, memory, approval, execution-log, and provider-setting tables with project ownership and indexes. Migration 1 uses create-if-missing so the Phase 2 database is upgraded in place. Credentials are only stored as an encrypted blob in `ai_providers.credential_enc`.
- **Provider boundary:** `electron/ai-engine.cjs` implements HTTP adapters and streaming parsers for OpenAI Responses, Anthropic Messages, DeepSeek/OpenAI-compatible chat completions, Gemini streaming content, and Ollama chat. Remote URLs require HTTPS; HTTP is limited to loopback. Connection state is written only from an actual service test. Error text is bounded and known key formats are redacted.
- **Credentials:** `electron/credential-store.cjs` uses Electron `safeStorage` asynchronous encryption when available, with the supported synchronous encryption fallback. Saving is refused if OS-backed encryption is unavailable. Decryption remains in the main process; renderer IPC returns only `credentialPresent`.
- **Agent roles:** Four role records are seeded once. A profile selects a provider and optional model override. Role labels do not imply that any provider is authenticated or included in a subscription. Antigravity and OpenCode are CLI execution environments, not extra models.
- **Task queue:** `electron/task-queue.cjs` serializes requests at concurrency one. Tasks and state changes persist in SQLite; requests can be cancelled, and failed/cancelled tasks can be retried from the UI. Streaming chunks travel only to the originating renderer through a narrow preload subscription.
- **Context engine:** `electron/project-context.cjs` excludes generated and VCS paths, secret-like filenames/contents, oversized files, and content beyond the per-agent character budget. Context sharing is explicitly opt-in and limited to checked project-relative files. Project memory is scoped by project and only approved notes enter opted-in context.
- **File proposal flow:** Code Studio asks a configured agent to return a complete file proposal. The renderer presents old/new text for review. `ai:apply-file` checks project path containment, displays native approval, snapshots the current file, writes through a temporary file, then logs the approved action. The model response itself cannot call file APIs or terminal APIs.
- **Local AI:** Ollama operations use its loopback HTTP API: version, tags, running models, pull stream, unload, and confirmed deletion. No model is bundled or downloaded at startup. Runtime memory suitability depends on the model and host system.
- **CLI integrations:** `electron/cli-adapters.cjs` uses `spawn` with `shell:false` for `agy` and `opencode`, detects versions, passes project cwd for task runs, and captures bounded output. Authentication is managed by each installed CLI. A real connection test is user-confirmed because it sends a provider request.
- **Renderer:** `AIWorkspace` is lazy-loaded. Agent tasks are sequential, and context/files are selected explicitly. The dashboard, themes, project manager, and Code Studio remain intact.

## Security boundary

The renderer receives only the typed preload API. The main process validates project names and project-relative file paths. File deletion requires a confirmation dialog; project file deletion uses Electron's Recycle Bin operation. Terminal execution always requires per-command user approval. API keys are encrypted by OS storage and are not exposed by provider listing or renderer APIs. Project context is private by default, and all AI file writes use a native approval plus recovery snapshot. See [security details](SECURITY.md).

## Current limits

- SQLite is a single-process local database. Its full WASM database image is rewritten on mutations; this favors portability for a personal workspace over high-volume concurrent writes.
- Backups cover existing files immediately before editor writes, not whole-project snapshots or files modified externally by a terminal command.
- Terminal commands are shell commands with the current user's permissions and may access anything that user can access. The approval dialog displays the exact command, but does not sandbox the command.
- Windows installer packaging and actual Windows 11 runtime behavior still require verification on Windows x64.
- Real credentials were not available for testing provider accounts; provider adapters were tested with mocked HTTP responses. Antigravity/OpenCode need separate CLI installation and account setup.
- Provider HTTP error statuses and transport results are tested, but account billing, quotas, model-specific availability, and streaming behavior against live provider accounts require user-side verification.
- Bug Doctor is an AI diagnostic conversation. It has no language-specific compiler/parser pipeline yet and cannot verify a suggested fix automatically.
- The AI code assistant currently supports reviewed whole-file proposals; it does not perform unattended multi-file edits. Terminal and package-manager actions remain outside AI execution.
- Ollama manages its local API but does not install the Ollama application, choose a custom model directory, or guarantee model fit in 8 GB RAM.
- The database uses sql.js and synchronously rewrites its image on each mutation, appropriate for a single-user desktop queue but not high-volume concurrent agent use.
