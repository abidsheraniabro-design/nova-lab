# NOVA LAB

**New Generation Developers — Build Apps. Fix Bugs. Ship Anywhere.**

NOVA LAB is an early-stage, local-first desktop development workspace. Phase 2 adds persistent project management and an offline-capable code studio while preserving the Phase 1 dashboard.

## Phase 2 features

- SQLite WASM database stored in Electron user data for projects, preferences, per-project editor settings, and terminal logs.
- Project create, import, open, rename, duplicate, archive/restore, search, and delete. Deleting registry entries preserves files unless the user explicitly checks the separate Recycle Bin option.
- File explorer with create, rename, move, and confirmation-gated delete actions.
- Locally bundled Monaco editor with tabs, language highlighting, search, Ctrl+S, and debounced auto-save.
- Backups of existing files before editor writes, with a recovery screen and 20-snapshot per-project retention.
- Integrated command terminal with an exact-command approval dialog and persisted execution logs.
- Persistent theme preference, project briefs, and per-project editor tab/selection state.
- Monaco loads only when Code Studio opens. Its bundled worker and language assets work without a network connection.

## Requirements

- Node.js 22 or newer.
- pnpm.
- Windows 11 x64 to run the intended desktop application and produce its installer. Source checks here run on Android/Linux ARM64; Windows runtime and NSIS packaging are not verified in this environment.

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

The output is written to `release/`. This command has not been executed in the current Android/Linux environment.

## Security and storage notes

The renderer has no Node integration and uses a frozen preload API. Terminal commands run with the current user's OS permissions after a native per-command approval dialog; approval does not create an OS sandbox. File backups cover existing files before editor saves, not files changed by external commands. See [architecture](docs/ARCHITECTURE.md) and [testing report](docs/TESTING.md) for details.

## Roadmap

AI providers, Ollama, OpenCode, diagnostics, Expo/Android workflows, GitHub features inside NOVA LAB, and other roadmap modules are still planned for later phases.

## License

MIT. See [LICENSE](LICENSE).
