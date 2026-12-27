# Changelog

The canonical changelog, including all earlier releases, is [../CHANGELOG.md](../CHANGELOG.md).

## 0.6.2 — Full-control agent flow, CLI install/sign-in, permissions and audit

- Adds per-user CLI install (official Claude/Codex/OpenCode downloads, progress, verification, uninstall), CLI browser sign-in/token flows, and provider OAuth (loopback + state + PKCE + encrypted tokens + silent refresh). Provider cards expose Install → Sign in → Signed in → Ready.
- Rewrites chat execution as a multi-step agent loop with terminal/file/directory/screenshot/git-snapshot tools, `[ Ask First | Allow All ]` toggle, inline approval cards with Allow All from now, Cancel that kills commands/CLIs and preserves partial output, and protected paths enforced in every mode.
- Adds audit log, pre-task git snapshots with restore, screenshot capture to `.nova/screenshots`, Agent settings tab (global default, protected paths, audit viewer, snapshots), migration 10, preload types/events, workflow syntax checks, and tests (`tests/agent-full-control.test.ts`, `tests/oauth-service.test.ts`). Version bumped to `0.6.2`.
- Windows x64 verification: tag workflow run [52082411856](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/52082411856) passed (27 test files, 188 passed / 6 skipped, NSIS/portable packaging, installer smoke, release publish, and asset checksum verification).
- Not verified: real upstream CLI install/auth invocations, live OAuth client exchange, and packaged Windows GUI click-through. See [RELEASE_NOTES.md](RELEASE_NOTES.md) and [RELEASE_REPORT.md](RELEASE_REPORT.md).

## 0.6.1 — Packaged renderer asset fix

- Sets Vite `base: './'` and makes `index.html` load `./favicon.svg`, fixing blank/unstyled packaged Electron windows that requested `/assets/...` under `file://`.
- Adds `tests/build-config.test.ts` regression coverage and bumps version to `0.6.1`.

## 0.6.0 — Agent CLI bridge + real terminal

- Adds **Tools → Agent CLIs** with PATH discovery (no CLI launch), path overrides, cached version metadata, approval-gated `--version` checks, bridge tests, and stop controls. Supports Claude Code, Codex CLI, OpenCode, Antigravity CLI, and DeepSeek Harness CLI, mapped to distinct `*-cli` provider types while leaving legacy one-shot `antigravity`/`opencode` providers separate. No migration 10 was needed.
- Adds `electron/agent-cli-discovery.cjs` and `electron/agent-cli-bridge.cjs`: fixed `--nova-lab-bridge` launch arguments, `shell:false`, native launch approval, sanitized environment, one long-lived process per CLI, newline-delimited JSON-RPC 2.0 (`initialize`, `ping`, `chat`, `chat.delta`, `shutdown`), timeouts/abort/disposal, safe Windows batch-shim wrapping, and clean shutdown on window close, crash, and quit. Protocol is documented in [AGENT_CLI_BRIDGE.md](AGENT_CLI_BRIDGE.md).
- Adds `electron/terminal-pty.cjs` plus an xterm.js terminal workspace: real `node-pty` sessions for PowerShell, Command Prompt, WSL, and Bash; canonical project/active-workspace cwd; symlink-escape rejection; outside-project approval warning; up to four sessions; bounded/redacted log persistence in the existing tables; interrupted status on restart.
- Adds host tests for discovery, the bridge (fake JSON-RPC server, timeout, abort, errors, approval caching, Windows wrapper/taskkill), and PTY (cwd rules, real spawn/output/resize/exit/limit/cleanup), plus Windows packaging `asarUnpack` and smoke checks for unpacked `node-pty` native files.
- Not verified in this environment: real stock CLI invocations or auth flows (upstream CLIs are not verified to implement the bridge protocol), real PTY interaction in the packaged Windows GUI, and live provider accounts.

- Windows x64 verification: branch run [50986184517](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50986184517) and tag run [50987904885](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50987904885) passed with 169 passed / 6 skipped tests, NSIS/portable packaging, unpacked `node-pty` checks, installer smoke, and release asset checksum verification. Exact asset sizes/digests are in [RELEASE_REPORT.md](RELEASE_REPORT.md).

## 0.5.2 — Update check and manual download

- Adds a lightweight update check with no silent auto-update, no `electron-updater`, no installer execution, and no new runtime dependencies: **Tools → Updates** shows the current version, a **Check for updates** button, and manual-download messaging.
- Adds `electron/update-check.cjs` (unauthenticated GitHub Releases API request with `User-Agent`, 8-second timeout, no tokens or analytics), semver-safe comparison with a prerelease rule, structured non-throwing results, and a 24-hour cache for successful results.
- Adds narrow `update:check` / `update:open-release` IPC and preload methods. Release URLs are built from the fixed repository and validated tag; opening a URL requires HTTPS on `github.com` under `/abidsheraniabro-design/nova-lab/releases`.
- Adds a silent one-time app-start check with a sidebar update badge and a non-blocking Updates panel for update-available, up-to-date, and error states.
- Adds mocked-fetch tests for version comparison, prerelease handling, malformed JSON, HTTP/network errors, timeout, cache behavior, and URL allowlist rejection; adds the workflow syntax check and README/limitations/security docs. Live packaged-app API/browser-open/GUI verification remains user-side.
