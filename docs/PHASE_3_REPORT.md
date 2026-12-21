# Phase 3 report — AI Development Engine

## Delivered in source

- Versioned SQLite migration preserving Phase 2 tables and adding provider/profile, conversation/message, task/event, project memory, approval, provider setting, and execution log records.
- OpenAI Responses, Anthropic Messages, DeepSeek/OpenAI-compatible chat completions, Gemini streaming content, and Ollama HTTP adapters with streaming where supported, timeout/cancel handling, safe endpoint rules, real connectivity checks, status/error mapping, and retry limits.
- Four editable agent role profiles, shared persisted project conversation, sequential queued multi-agent responses, task history, retry, and cancellation.
- Explicitly selected and opt-in project context, exclusion and size limits, project-isolated approved memory.
- OS-encrypted provider credentials through Electron safeStorage and narrow context-isolated IPC.
- Monaco AI proposal preview with user approval and automatic pre-write backup; Ollama model status/pull/unload/confirmed delete; optional `agy` and OpenCode CLI integration.
- Bug Doctor entry point for asking a configured agent to analyze supplied build/runtime/test diagnostics.

## Automated verification

See [TESTING.md](TESTING.md) for exact commands and result totals. Tests use mocked providers and require no credentials or paid service. Build and test results establish local code-path behavior only.

## Not verified or not included

- No live provider account was used. Real credentials, model availability, provider quotas, billing, and streaming must be checked by the user.
- Google Antigravity and OpenCode require separately installed CLIs, login, and CLI-side provider configuration. Their execution was not available in this environment.
- Windows 11 runtime, DPAPI encryption, Electron dialog workflows, and NSIS installer were not run; development occurred on Android/Linux ARM64.
- Bug Doctor is an AI analysis interface, not a deterministic language parser or automatic fix verifier. User-applied edits must be tested using the project's own test/build commands.
- AI can propose a full-file replacement in Code Studio, but does not perform unattended multi-file edits or execute terminal commands. There is no provider token/cost monitor or automatic local-model unload policy.
- Ollama integration talks to an existing local service; it does not install Ollama or configure its model directory.

## Windows verification checklist

1. Install dependencies with pnpm and run `pnpm build`, `pnpm lint`, and `pnpm test`.
2. Run `pnpm desktop:win` on Windows 11 x64 and install the generated NSIS package.
3. Confirm Phase 1 dashboard/themes and Phase 2 project, editor, recovery, and terminal approval behavior.
4. Confirm safeStorage encrypt/decrypt and credential deletion under Windows DPAPI.
5. Test provider setup and streaming with accounts you are authorized to use; verify billing before sending prompts.
6. Test Ollama loopback APIs with one small model and monitor memory.
7. Test installed Antigravity/OpenCode CLIs in a disposable project and confirm their account, sandbox, and approval behavior.
8. Apply a reviewed AI file proposal, confirm a backup is created, then restore it from recovery.
