# AI providers and agent roles

## Provider setup

Open **AI Team → Providers**, add a provider, set its endpoint and model, and save. Enter cloud keys only in the password field. Electron main-process IPC sends the key to Electron `safeStorage`; NOVA LAB refuses to store it if OS-backed encryption is unavailable. A successful test is required before an agent can send requests. Provider requests can incur usage charges under the provider's account; NOVA LAB does not create an account or bypass provider billing.

| Role/provider | Integration | Authentication |
| --- | --- | --- |
| Google Antigravity | Installed `agy` CLI, plan mode | CLI's own supported sign-in |
| Claude | Anthropic Messages API | Anthropic API key |
| DeepSeek | DeepSeek chat completions | DeepSeek API key |
| ChatGPT | OpenAI Responses API | OpenAI API key |
| Google Gemini | Gemini streaming content API | Gemini API key |
| Ollama | Local Ollama HTTP API | Local service; no cloud key |
| OpenAI-compatible | Chat completions endpoint | Endpoint-specific key |
| OpenCode | Installed `opencode` CLI | Provider configured in OpenCode |

Role names are user-facing responsibility profiles. They are not claims that the matching web subscription includes API access. Antigravity and OpenCode are CLI tools/environments rather than model providers. CLI connection testing sends a real short prompt only after a native confirmation; that request may consume quota.

Cloud HTTP tests query provider model metadata. They do not generate a model response. A model must be selected for chat. The selected model name and endpoint are provider-specific; NOVA LAB does not invent fallback model IDs. For compatible services, use their documented base URL and model format.

## Collaboration and context

Select one or more connected agents in the shared project chat. Agents execute sequentially (one active task) to avoid simultaneous project edits and excess memory use. Conversation and task history are local in the project's SQLite records. Currently agents return analysis/text only; the AI execution path does not invoke project filesystem, shell, Git push, or merge actions.

Project file sharing is off by default. To share context, enable the checkbox and select the exact files for that request. Common secret files, detected secret-like values, generated folders, and oversized files are excluded. Review exclusions before sending. Approved project memory is included only when explicit context sharing is enabled. Provider privacy and retention terms still apply once data is sent to that provider.

## Tested versus unverified

Automated tests mock provider HTTP endpoints and verify request formats, response parsing, status mapping, and offline handling. No real provider credentials were used for this release. Live account entitlement, key validity, quotas, charges, and model-specific behavior therefore remain user-side verification steps. OpenCode and Antigravity require their respective CLIs on PATH and independent account configuration.

## Official integration references

- [OpenAI API overview](https://platform.openai.com/docs/overview)
- [Anthropic streaming Messages API](https://platform.claude.com/docs/en/build-with-claude/streaming)
- [DeepSeek chat completion API](https://api-docs.deepseek.com/api/create-chat-completion/)
- [Gemini API documentation](https://ai.google.dev/gemini-api/docs)
- [Google Antigravity headless CLI](https://antigravity.google/docs/cli/headless/)
- [OpenCode CLI commands](https://opencode.ai/docs/cli/commands)
- [Ollama chat API](https://docs.ollama.com/api/chat)
