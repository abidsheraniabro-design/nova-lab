# AI agents and providers

NOVA LAB seeds 20 manager agent profiles: four original roles (Google Antigravity, Claude, DeepSeek, ChatGPT) and sixteen Manager AI workers. **AI Team → Manager Team** lets the user pick one connected manager as team leader and delegate a request; the leader divides it into work items for the remaining connected managers according to each worker's capacity (1–5 items per run, at most 20 items). Work items run sequentially in an isolated per-run workspace (detached Git worktree or filtered project copy). Completed results wait for the user's Approve or Reject decision; auto-approval is off by default and applies only when ticked before delegating. File changes captured from the workspace are applied to the project only after approval and an explicit **Apply to project** confirmation, with backups of replaced files. See [manager team](MANAGER_TEAM.md).

These profiles are not proof of provider access. A profile is selectable as a team leader or worker only when enabled and its provider has passed a real connection test (the leader must be connected).

The shared chat offers a local heuristic leader recommendation based on the task wording, project file extensions, saved profile responsibilities, and verified provider availability. The user chooses the leader; additional selected agents run serially in the same project conversation and can review preceding messages. Recommendations describe profile fit, not tested model quality. Workspace edits, terminal commands, builds, and device actions still use their dedicated NOVA LAB flows and approval gates.

- OpenAI API use requires OpenAI API credentials and billing as applicable; a ChatGPT subscription is separate.
- Anthropic API use requires Anthropic API access and billing as applicable. Claude Code CLI use is provider-controlled.
- DeepSeek uses its official API when configured.
- Google Gemini uses its supported API integration. Antigravity is invoked through a detected CLI adapter when available; NOVA LAB does not extract Google browser sessions or treat a browser subscription as an API.
- Ollama requests stay on the local configured endpoint, subject to the installed runtime and model.
- OpenCode is an execution environment, not a fifth model.

Credentials are held by the Electron main process and stored using Electron `safeStorage` where the platform reports it available. The renderer receives credential presence, not raw keys. Actual Windows credential behavior requires Windows runtime verification. Sharing selected project files with a remote provider is an explicit per-request choice.

Not implemented: parallel agent execution, automatic merge of overlapping workspace changes, conflict-aware code integration, and applying changes without user approval. Manager Team work is sequential: each run uses one isolated workspace, per-item changes are captured and diffed, and approved items are applied to the project only on explicit confirmation with backups. API-only agents do not edit workspace files; CLI-backed agents (Antigravity, OpenCode) can. Tests validate roster rules, recommendation rules, availability handling, capacity planning, approval defaults, workspace isolation/diffing/path safety, and apply-with-backup; they do not benchmark provider capabilities. See [provider setup](AI_PROVIDERS.md) and [security](SECURITY.md).
