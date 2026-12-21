# AI agents and providers

NOVA LAB includes four role profiles: Google Antigravity, Claude, DeepSeek and ChatGPT. They are labels and task profiles, not proof of provider access. Each requires an independently configured provider and a successful real connection test. Agents run sequentially in the current shared conversation; they do not receive isolated branches/worktrees or automatically merge code.

- OpenAI API use requires OpenAI API credentials and billing as applicable; a ChatGPT subscription is separate.
- Anthropic API use requires Anthropic API access and billing as applicable. Claude Code CLI use is provider-controlled.
- DeepSeek uses its official API when configured.
- Google Gemini uses its supported API integration. Antigravity is invoked through a detected CLI adapter when available; NOVA LAB does not extract Google browser sessions or claim a browser subscription is an API.
- Ollama requests stay on the local configured endpoint, subject to the installed runtime and model.
- OpenCode is an execution environment, not a fifth model.

Credentials are held by the Electron main process and stored using Electron `safeStorage` where the platform reports it available. The renderer receives credential presence, not raw keys. Actual Windows credential behavior requires Windows runtime verification. Sharing selected project files with a remote provider is an explicit per-request choice.

Current collaboration does not include leader recommendation, independent worktrees, automatic task splitting, code integration, or conflict-aware merging. File writes and terminal operations have separate approvals. See [provider setup](AI_PROVIDERS.md) and [security](SECURITY.md).
