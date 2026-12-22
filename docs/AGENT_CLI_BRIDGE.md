# Agent CLI discovery, bridge, and real PTY

NOVA LAB v0.6.0 adds two native integrations that are deliberately separate from cloud API providers:

1. **Agent CLI discovery + bridge** — detect locally installed agent CLIs and talk to them through one long-lived, approval-gated JSON-RPC process per CLI.
2. **Real terminal** — interactive PTY sessions rendered with xterm.js and hosted by `node-pty` in the Electron main process.

AntiGem (`github.com/antigem/antigem`, GPL-3.0) was consulted only as interface inspiration for "bring your own installed agent CLI". No AntiGem source code, protocol definitions, or implementation details are copied or linked into NOVA LAB. NOVA LAB is MIT-licensed.

## Supported catalog

| CLI id | Display name | Provider type | Executable looked up |
| --- | --- | --- | --- |
| `claude` | Claude Code | `claude-cli` | `claude` |
| `codex` | OpenAI Codex CLI | `codex-cli` | `codex` |
| `opencode` | OpenCode | `opencode-cli` | `opencode` |
| `agy` | Antigravity CLI | `agy-cli` | `agy` |
| `dsh` | DeepSeek Harness CLI | `dsh-cli` | `dsh` |

NOVA LAB does not bundle, download, or install any of these CLIs. Install and sign in to them yourself. Each CLI uses its own saved account and provider quota; NOVA LAB never reads or stores their credentials. The existing one-shot `antigravity` and `opencode` provider types remain available and are separate from the new `agy-cli` / `opencode-cli` bridge providers.

## Discovery (`electron/agent-cli-discovery.cjs`)

- Detection runs only the platform PATH resolver with a fixed binary name: `where.exe <binary>` on Windows and `which <binary>` on macOS and Linux. `shell` is always `false`.
- Discovery **never starts a catalog CLI**. It only parses the resolver's stdout.
- On Windows, results are ranked `.exe`, `.cmd`, `.bat`, `.com`, then other extensions.
- Every detected or user-supplied path is canonicalized through `electron/path-safety.cjs` (`canonicalExecutable`). Relative paths, directories, non-files, null bytes, and canonical targets outside the allowed roots are rejected.
- A user can override a CLI path under **Tools → Agent CLIs**. Overrides must be absolute paths and are canonicalized with no implicit allowed root. Saved overrides and cached version metadata live in the existing `settings` table (`agentCliOverrides`, `agentCliVersions`); no schema migration is required.
- Version metadata is cached per CLI id **and canonical binary path**. A cached version is reused only when the canonical path still matches.
- `--version` probing is explicit and approval-gated: **Check version** opens a native dialog showing the binary path and explains that only `<binary> --version` runs. Version probing uses the same launch rules as the bridge (fixed arguments, `shell:false`, sanitized environment).
- `cliLaunchSpec` handles Windows `.cmd` / `.bat` shims without enabling a shell: `cmd.exe /d /s /v:off /c call "C:\path\shim.cmd" ...`. Arguments and paths with `%`, quotes, or control characters are rejected so batch variable expansion cannot be abused.
- `sanitizeCliEnv` passes only non-secret process plumbing (`PATH`, `SystemRoot`, `ComSpec`, `TEMP`, `HOME`, locale, XDG directories, and similar) plus `NOVA_LAB_BRIDGE_MODE=1`. Provider API keys, tokens, passwords, and other NOVA LAB credential variables are not inherited.

## Bridge (`electron/agent-cli-bridge.cjs`)

### Lifecycle and approvals

- One long-lived child process exists per CLI id, shared by all requests to that CLI. Concurrent first requests wait for the same creation.
- Launch is always `spawn(command, fixedArgs, { shell:false, windowsHide:true, stdio:['pipe','pipe','pipe'] })` with a canonical working directory and the sanitized environment. On POSIX the child is detached so its process group can be terminated.
- Before the first spawn, the main process shows a native approval dialog with the CLI name, canonical binary path, version, fixed arguments, and protocol summary. Approval is remembered in memory for the app session and keyed by `id + canonical binaryPath + version`; a different path or version asks again. Approval is never persisted to disk.
- A version is required before connecting or testing a CLI provider. If no cached version exists for the current canonical path, the native `--version` approval runs first.
- `chat` is capped at 200 messages; each message content must be non-empty and at most 1 MiB. Request frames are capped at 4 MiB, pending requests per bridge at 32, and any single timeout at 30 minutes.
- Timeouts, external `AbortSignal` cancellation, protocol violations, and stdin failures dispose the process (Windows: `taskkill.exe /PID <pid> /T /F`, POSIX: process-group `SIGTERM` then `SIGKILL`). Subsequent requests start a fresh process and require approval again only if the path/version changed (approval remains valid for the session).
- Clean shutdown sends `shutdown`, waits for the response up to the grace period, then disposes and waits for exit. Window close, renderer crash, and `before-quit` call shutdown; `before-quit` delays quitting until bridge shutdown settles and SQLite is saved.

### Wire protocol — "Nova Agent Bridge" 1.0

This protocol is defined by NOVA LAB. It is not AntiGem's protocol and is not claimed to be implemented by stock upstream CLIs.

- **Transport:** newline-delimited JSON-RPC 2.0 over UTF-8 stdin/stdout of one child process. Every frame is exactly one JSON object on one line terminated by `\n`. The client (NOVA LAB main process) always sends the fixed launch flag `--nova-lab-bridge` and no caller-supplied arguments.
- **Framing limits:** an incoming line or accumulated stdout frame larger than 4 MiB fails the bridge with `CLI_PROTOCOL_ERROR`. Blank lines are ignored. Non-JSON lines on stdout are never interpreted as protocol; they are kept only as bounded diagnostic text (last 16 KiB) used in error messages.
- **stderr:** diagnostic only. The last 16 KiB is retained and forwarded to internal observers, never parsed as JSON-RPC.
- **IDs:** the client allocates positive integer request ids starting at 1.
- **Ordering:** responses may arrive in any order. Notifications may arrive between responses.

#### Requests (client → CLI)

| Method | Params | Result | Notes |
| --- | --- | --- | --- |
| `initialize` | `{ protocolVersion: "1.0", client: { name: "nova-lab", version: "<app version>" }, cli: { id: "<cli id>" } }` | Any JSON object (stored as server info) or any value | Must be the first request after spawn. 10-second timeout by default. A timeout or error disposes the process. |
| `ping` | `{}` | Any JSON value | Used by **Test bridge** and health checks. |
| `chat` | `{ messages: [{ role: "system" \| "user" \| "assistant", content: "..." }], cwd: "<canonical absolute path>", model: "<string, may be empty>" }` | A string, or `{ "text": "<string>" }` | Streaming text may arrive through `chat.delta` notifications before the response. |
| `shutdown` | `{}` | Any JSON value (for example `{ "ok": true }`) | The CLI should reply and then exit. After the grace period the client terminates it regardless. |

Unknown methods must receive a standard JSON-RPC error. Error responses use `{ "jsonrpc": "2.0", "id": <id>, "error": { "code": <integer>, "message": "<string>", "data"?: <any> } }`, which NOVA LAB surfaces as a `CLI_RPC_ERROR` carrying `rpcCode` and `rpcData`.

#### Responses (CLI → client)

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"1.0"}}
```

or

```json
{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}
```

#### Notifications (CLI → client)

`chat.delta` carries incremental text for an in-flight `chat` request. `requestId` is the `id` of that `chat` request. `text` (or `delta`) must be a string; empty chunks are ignored.

```json
{"jsonrpc":"2.0","method":"chat.delta","params":{"requestId":4,"text":"Hello "}}
```

Other notification methods are ignored by the chat stream and forwarded only to internal observers.

#### Server-initiated requests

The protocol is client-request / server-response with server notifications only. If the CLI sends a frame that has both `id` and `method`, NOVA LAB replies with JSON-RPC error `-32601` ("NOVA LAB bridge clients do not implement server-initiated requests") and does not execute it.

#### Error codes surfaced by the bridge

`CLI_NOT_AVAILABLE`, `CLI_APPROVAL_DENIED`, `CLI_PATH_REJECTED`, `CLI_ARGS_REJECTED`, `CLI_CWD_REJECTED`, `CLI_INVALID_REQUEST`, `CLI_BUSY`, `CLI_START_FAILED`, `CLI_STDIN_ERROR`, `CLI_PROTOCOL_ERROR`, `CLI_EXITED`, `CLI_RPC_ERROR`, `CLI_TIMEOUT`, `CLI_ABORTED`, `CLI_CLOSED`, `CLI_DISPOSED`.

### Compatibility caveat

The bridge is a transport and provider-integration layer. It requires the launched CLI (or a user-supplied wrapper referenced by a path override) to speak Nova Agent Bridge 1.0 and accept `--nova-lab-bridge`. Stock `claude`, `codex`, `opencode`, `agy`, and `dsh` installations were not available in the build environment, and no claim is made that upstream releases accept this flag. Running a bridge connection or test against an unmodified CLI that rejects unknown flags will fail with the CLI's own exit/error message. Automated bridge tests use a fake Node.js JSON-RPC echo server.

## Provider integration

- Each catalog CLI maps to its own `ai_providers.provider_type`: `claude-cli`, `codex-cli`, `opencode-cli`, `agy-cli`, `dsh-cli`.
- Leader and worker agents continue to reference providers through the existing `ai_agent_profiles.provider_id` column. No new provider columns or schema migration 10 were needed.
- In **AI Workspace → Providers**, the new CLI provider kinds hide endpoint and API-key fields (and clear any stored endpoint/credential if an existing provider is switched to a CLI kind). The existing `antigravity` and `opencode` one-shot types remain unchanged.
- A CLI provider must pass **Test connection** before an agent using it can send requests. Testing runs a real small `chat` request through the approval-gated bridge and may consume the CLI's own quota or incur provider charges.
- Team leader/worker planning and chat requests route through the same bridge; the JSONL protocol carries only messages, workspace cwd, model name, and system/user context already approved by the user. The CLI may itself have filesystem or network tools under its own configuration and permissions; NOVA LAB's file-apply approval still gates writes back into the project through Manager Team.

## Real terminal (PTY)

- `electron/terminal-pty.cjs` loads `node-pty` lazily in the Electron main process, so a missing native module is reported in the Terminal panel instead of preventing app startup. Electron Builder unpacks `node_modules/node-pty/**/*` from the asar (`asarUnpack`), and the Windows smoke test checks the unpacked `pty.node`, `conpty.node`, and `conpty_console_list.node` files.
- One PTY exists per opened terminal session; up to 4 PTY sessions may be active at once, and duplicate working directories are rejected. `node-pty` output is streamed to the focused renderer through `terminal:session-output`, bounded to 512 KiB in memory, and the latest 256 KiB of redacted output is persisted to `terminal_logs` (about once per second and on exit). `terminal_sessions` / `terminal_logs` are reused; no new schema migration was added.
- `resolvePtyCwd` resolves the project root with `realpath`. If the user selects an active agent worktree workspace (`ai_team_runs.workspace_root` with `workspace_status='active'`), its canonical path becomes the cwd; otherwise the project root is used. A workspace root must be absolute, existing, and a directory. A symlink inside the project whose canonical target is outside is rejected with `WORKSPACE_SYMLINK_ESCAPE`; a workspace root outside the project must belong to an active run and is flagged `outsideProjectRoot`.
- Opening a PTY always shows a native approval dialog (warning style when the cwd is outside the project root) with the shell command and canonical working directory. After approval, keyboard input goes straight to the shell without per-command prompts; the PTY is not an OS sandbox. Stopping a session asks for confirmation.
- Profiles: `powershell` (`powershell.exe -NoLogo -NoProfile`), `cmd` (`cmd.exe /d`), `wsl` (`wsl.exe --distribution <installed distro>`, checked with `wsl --list --verbose` and a strict distro-name validator), and `bash` (`/bin/bash --noprofile --norc -i` when present, otherwise `/bin/sh -i`, POSIX hosts only). `bash` is rejected on Windows; Windows profiles are rejected elsewhere.
- Closing a window, a renderer crash, or app quit marks live PTY sessions `interrupted` and disposes them. On next launch, stale `running` rows are reported as `interrupted` when listed.
- Renderer: xterm.js 6 with the Fit addon, session tabs, profile/distro/workspace selectors, copy/paste, resize propagation, and connection state.
