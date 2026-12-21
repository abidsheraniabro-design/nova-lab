# Architecture

## Phase 1 foundation

- **Renderer:** React + TypeScript + Vite. The dashboard runs in the browser for local development and can be loaded by Electron.
- **Desktop shell:** Electron main process in `electron/main.cjs`. Context isolation is on, Node integration is off, and the renderer is sandboxed.
- **Preload:** Intentionally exposes no APIs yet. Future features must use narrowly scoped IPC handlers with validation and approval boundaries.
- **Current state:** Dashboard-created project briefs persist in browser `localStorage`. This is temporary renderer-local storage; SQLite and per-project files are planned for Phase 2.
- **Packaging:** electron-builder is configured for a per-user selectable Windows NSIS installer and shortcuts. Artifacts are not included in the source repository.

## Planned boundary

The renderer will own presentation only. Filesystem, process, credential, Git, database, and installer operations will be implemented in the main process behind typed IPC contracts. External services must show their real connection state. No provider credentials or service access are included in Phase 1.
