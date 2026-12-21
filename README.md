# NOVA LAB

**New Generation Developers — Build Apps. Fix Bugs. Ship Anywhere.**

NOVA LAB is an early-stage, local-first desktop development workspace. This repository contains **Phase 1: the Electron foundation and dashboard**. It does not yet implement the full AI development environment described in the product roadmap.

## Current phase

- Responsive dark-first dashboard with a light theme toggle.
- Project brief capture persisted locally in browser storage.
- Honest status indicators: provider, GitHub, local AI, terminal, Android, and tools are not represented as connected when they are not implemented.
- Electron shell with context isolation, renderer sandboxing, and Node integration disabled.
- Windows NSIS packaging configuration.

## Requirements

- Node.js 22 or newer (Node.js 26 used during initial development).
- pnpm.
- Windows 11 x64 is required to produce and run the Windows installer. The current development environment is Android/Linux ARM64, so a Windows installer has not been built or verified here.

## Development

```sh
pnpm install
pnpm dev
```

The command opens the Vite renderer in Electron. To build the renderer:

```sh
pnpm build
```

To package a Windows installer on Windows x64:

```sh
pnpm desktop:win
```

The installer output is written to `release/`. This command has not been executed in the current Android/Linux environment.

## Roadmap

The intended sequence is documented in [Architecture](docs/ARCHITECTURE.md). Upcoming work includes SQLite and project management, Monaco and terminal, managed tool installation, Ollama and OpenCode, provider-backed agents, diagnostics, Expo/Android workflows, GitHub operations, and recovery/security features. These features are not yet implemented.

## Security

The Electron renderer is sandboxed and has no Node integration. The preload currently exposes no APIs. Never put credentials in source files or commit `.env` files.

## License

MIT. See [LICENSE](LICENSE).
