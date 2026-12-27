# NOVA LAB v0.6.1 — Packaged renderer asset fix

## What changed in v0.6.1

- **Fixed blank/broken packaged app UI:** Vite now builds the renderer with a relative base (`base: './'`), and `index.html` loads the favicon from `./favicon.svg`. Previously the packaged Electron app requested `/assets/...` and `/favicon.svg` from the app root, which failed under `file://` and could leave the window blank or unstyled.
- Adds a regression test (`tests/build-config.test.ts`) that asserts the relative Vite base, the relative favicon path, and relative `./assets/` URLs in the built `dist/index.html`.
- All v0.6.0 features remain included: Agent CLI bridge and real interactive PTY terminal.
- Version bumped to `0.6.1`.

# v0.6.0 feature summary — Agent CLI bridge + real terminal

NOVA LAB can now detect locally installed agent CLIs and route leader/worker agents through a native bridge, and its **Terminal** workspace runs real interactive PTY sessions. Nothing is bundled, installed, or auto-updated by NOVA LAB.

## Agent CLIs

- **Tools → Agent CLIs** detects `claude` (Claude Code), `codex` (OpenAI Codex CLI), `opencode` (OpenCode), `agy` (Antigravity CLI), and `dsh` (DeepSeek Harness CLI) on PATH using `where.exe` on Windows or `which` on macOS/Linux. Discovery never launches a CLI; it only asks the platform resolver where a binary is.
- **Install and sign in to these CLIs yourself.** NOVA LAB does not bundle, download, install, or authenticate them, and does not read or store their credentials. They are third-party tools with their own licenses, accounts, and usage costs.
- **Path overrides and versions:** each CLI card can store an absolute path override (canonicalized; symlink escapes and relative paths rejected). **Check version** runs only `<binary> --version` after a native approval dialog and caches the version per canonical binary path. Overrides and version metadata live in the existing `settings` table.
- **Bridge:** connecting, testing, or using a CLI provider opens a native approval dialog showing the canonical binary path and version, then starts one long-lived child for that CLI with `shell:false`, fixed `--nova-lab-bridge` arguments, and a sanitized environment (no provider API keys or tokens). Traffic is newline-delimited JSON-RPC 2.0 ("Nova Agent Bridge 1.0") with `initialize`, `ping`, `chat`, `chat.delta` notifications, and `shutdown`. Timeouts and cancellation dispose the process; window close, renderer crash, and app quit shut it down cleanly.
- **Provider mapping:** `claude-cli`, `codex-cli`, `opencode-cli`, `agy-cli`, and `dsh-cli` are distinct provider types in the existing `ai_providers` table. Leader and worker agents reuse `ai_agent_profiles.provider_id`; no schema migration 10 was needed. CLI providers hide endpoint/API-key fields in **AI Workspace → Providers**, require a successful connection test, and leave the legacy one-shot `antigravity`/`opencode` providers unchanged.
- **Protocol reference:** see [docs/AGENT_CLI_BRIDGE.md](https://github.com/abidsheraniabro-design/nova-lab/blob/v0.6.1/docs/AGENT_CLI_BRIDGE.md).
- **Attribution:** AntiGem (`github.com/antigem/antigem`, GPL-3.0) was interface inspiration only. No AntiGem code, protocol, or assets were copied; NOVA LAB remains MIT-licensed.

## Real terminal

- **Terminal** now runs interactive PTY sessions using `node-pty` in the Electron main process and xterm.js 6 with the Fit addon in the renderer, replacing the previous placeholder. It reuses the existing `terminal_sessions` / `terminal_logs` tables.
- **Profiles:** Windows PowerShell, Command Prompt, WSL (an installed distribution picked from `wsl --list --verbose`), and native Bash on macOS/Linux. Up to four PTY sessions can be active at once; a second session for the same working directory is refused.
- **Approval and cwd:** every open shows a native approval dialog with the exact shell command and canonical working directory (warning style when outside the project root). The cwd is the project root, or an active agent run's isolated worktree selected from the workspace list. Symlinks inside the project that resolve outside are rejected. After opening, keyboard input goes directly to the shell with no per-command approval, and the PTY is not an OS sandbox.
- **Output:** streamed live with session tabs, resize propagation, and copy/paste. Memory output is capped at 512 KiB; the latest redacted 256 KiB snapshot is persisted about once per second and on exit. Window close, renderer crash, and app quit mark shells `interrupted`; stale running rows are listed as `interrupted` on restart.

## Packaging and checks

- v0.6.0 added `node-pty@1.1.0`, `@xterm/xterm@6.0.0`, and `@xterm/addon-fit@0.11.0`. Electron Builder unpacks `node_modules/node-pty/**/*` via `asarUnpack` so its Windows x64 prebuilds remain loadable.
- The Windows release workflow syntax-checks `path-safety.cjs`, `agent-cli-discovery.cjs`, `agent-cli-bridge.cjs`, and `terminal-pty.cjs`, runs build, lint, and tests, packages NSIS and portable EXEs, and extends the installer smoke test to confirm unpacked `pty.node`, `conpty.node`, and `conpty_console_list.node` files exist before app launch.
- New host tests cover discovery with mocked PATH resolvers (asserting no CLI spawn), the bridge against a real fake JSON-RPC echo server (round-trip, streaming deltas, timeout, abort, errors, approval caching, environment stripping, shutdown, Windows shim wrapper/taskkill), and PTY cwd rules plus real host `node-pty` spawn/output/resize/exit/limits/cleanup.

## Not verified in this environment

- **Real agent CLI invocations and authentication:** stock `claude`, `codex`, `opencode`, `agy`, and `dsh` binaries were not installed and could not be launched. It is not verified that upstream releases accept the fixed `--nova-lab-bridge` flag or implement Nova Agent Bridge 1.0; a stock CLI that rejects the flag will fail its bridge test. Real CLI sign-in/auth flows, provider-quota behavior, and leader/worker requests through a live CLI remain user-side verification. Automated tests use a fake Node.js JSON-RPC server.
- **Real PTY in the packaged Windows GUI:** Windows CI verifies unpacked native files, app startup, and the existing PowerShell host-shell integration test, but not a live ConPTY/xterm.js session. Host tests on the Android/Linux ARM64 environment spawn real PTYs through `node-pty`; interactive Windows PowerShell/WSL terminals, resizing, and copy/paste on a physical Windows 11 desktop remain user-side verification.
- **Live provider/GitHub accounts and Windows GUI click-through** of the new Agent CLIs and Terminal panels are not verified; no code-signing certificate is configured, so the installer and portable EXE remain unsigned and Windows may show an unknown publisher warning.

Download the installer or portable EXE from GitHub Releases, compare its SHA-256 with that release's `SHA256SUMS.txt`, and run it yourself. NOVA LAB has no silent auto-update, no `electron-updater`, and does not install updates. See [KNOWN_LIMITATIONS.md](https://github.com/abidsheraniabro-design/nova-lab/blob/v0.6.1/docs/KNOWN_LIMITATIONS.md), [SECURITY.md](https://github.com/abidsheraniabro-design/nova-lab/blob/v0.6.1/docs/SECURITY.md), and [TESTING.md](https://github.com/abidsheraniabro-design/nova-lab/blob/v0.6.1/docs/TESTING.md).
