# NOVA LAB v0.6.2 — Full-control agent flow, CLI install/sign-in, permissions and audit

## What changed in v0.6.2

- **Provider flow:** the **Providers** tab now shows CLI cards with per-user **Install**, **Sign in**, **Signed in**, and **Ready** states, plus OAuth cards for OpenAI, Anthropic, and Google. Installing a CLI downloads the official archive into `%APPDATA%/nova-lab/cli/` (no admin rights or system-wide install), verifies it with `--version`, and never bundles third-party binaries. `agy` and `dsh` remain manual-install/token flows.
- **CLI sign-in:** Claude, Codex, OpenCode, and `agy` run their own browser sign-in commands with live output/URL detection, status probing, cancellation, and sign-out. `dsh` (and other token-mode CLIs) saves a NOVA LAB token encrypted with OS `safeStorage` in the per-CLI config adapter. CLI credentials stay with the CLI; NOVA LAB does not copy them.
- **Provider OAuth and API keys:** loopback OAuth (`127.0.0.1:<random>/callback`) with CSRF state verification, PKCE S256, token exchange, encrypted access/refresh tokens, silent refresh, and startup refresh is available for OpenAI, Anthropic, and Google when `NOVA_{OPENAI,ANTHROPIC,GOOGLE}_OAUTH_CLIENT_ID` (and optional `_SECRET`) are configured. API-key providers remain encrypted with `safeStorage` and stay connected across restarts. Without OAuth client IDs, the OAuth cards clearly show that configuration is required; CLI browser sign-in is the default real sign-in path.
- **Full-control chat:** chat tasks now run a multi-step plan → tool → result → next → final agent loop with max iterations and a timeout. Available tools are terminal commands, file write/delete/read, directory creation/listing, screenshots, and git snapshots. CLI providers in Allow All mode are invoked with their per-CLI auto-approve flags; Ask First and all local tool calls route through NOVA LAB's `ToolExecutor`.
- **Permissions:** an inline `[ Ask First | Allow All ]` toggle sits by the chat composer. Ask First shows inline approval cards with **Allow**, **Deny**, and **Allow All from now**; Allow All runs workspace commands/file operations without prompts but still enforces protected paths (Windows system folders, `~/.ssh`, `~/.aws`, `~/.gnupg`, custom entries, and similar credential locations) in both modes. Per-chat defaults and the Settings global default persist across reloads/restarts.
- **Cancel:** the chat **Cancel** button aborts the agent loop/CLI request, kills running commands or CLI processes (SIGTERM then SIGKILL/taskkill fallback), dismisses pending approvals, writes “Cancelled by user” to the conversation, and preserves partial output.
- **Screenshot:** a **Screenshot** button (and an agent `screenshot` tool) captures the desktop and saves a PNG under `.nova/screenshots/` in the active workspace.
- **Audit and snapshots:** every command, file write/delete/directory operation, screenshot, git snapshot, and blocked/denied action is written to the audit log (timestamp, action, target, decision). Settings → **Agent settings** provides an audit viewer, protected-path editor, global permission default, pre-task git snapshot toggle, and snapshot list with restore (`git stash create` + ref; restore resets the working tree).
- **Schema:** migration 10 adds `ai_conversations.permission_mode`, `ai_messages.meta_json`, and the `provider_auth`, `agent_approvals`, `audit_log`, and `task_snapshots` tables. Existing databases migrate automatically.

## Tests and packaging

- Adds `tests/agent-full-control.test.ts` and `tests/oauth-service.test.ts` covering protected paths, Allow All tool execution, inline approval decisions, Allow All from now persistence, cancellation process kills, multi-step agent loop, screenshot path safety, git snapshots, CLI auth/token storage, provider OAuth/refresh, OAuth state rejection, and CLI registry flags.
- Host verification: `pnpm build`, `pnpm lint`, and `pnpm test` pass (193 passed, 1 platform-specific skipped across 26 passed + 1 skipped files; one unrelated pre-existing `terminal-pty.test.ts` retry can be flaky under host load).
- Windows release workflow syntax-checks the new Electron modules and builds NSIS + portable x64 artifacts, runs the installer smoke test, publishes the GitHub Release on `v*` tags, and verifies downloaded asset checksums.
- Version bumped to `0.6.2`.

## Not verified in this environment

- Real official download URLs and signed-in CLI flows against live Claude Code, Codex, OpenCode, Antigravity CLI, or DeepSeek Harness binaries were not executed in this environment; tests use mocks/fake processes. Direct downloads depend on upstream release availability and network access.
- Live OAuth token exchange with real provider client IDs and a real browser callback was not executed; tests use a local loopback callback and mocked token endpoint.
- Packaged Windows GUI click-through for the new Providers/Agent settings/approval cards and real desktop screenshot capture on a physical Windows desktop remain user-side verification. The installer remains unsigned.
