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

## Security boundary

The renderer receives only the typed preload API. The main process validates project names and project-relative file paths. File deletion requires a confirmation dialog; project file deletion uses Electron's Recycle Bin operation. Terminal execution always requires per-command user approval. No credentials are stored or exposed by Phase 2.

## Current limits

- SQLite is a single-process local database. Its full WASM database image is rewritten on mutations; this favors portability for a personal workspace over high-volume concurrent writes.
- Backups cover existing files immediately before editor writes, not whole-project snapshots or files modified externally by a terminal command.
- Terminal commands are shell commands with the current user's permissions and may access anything that user can access. The approval dialog displays the exact command, but does not sandbox the command.
- Windows installer packaging and actual Windows 11 runtime behavior still require verification on Windows x64.
