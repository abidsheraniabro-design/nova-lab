# Security and approval model

## Credentials

Provider keys enter the sandboxed renderer through a password input and cross a narrow context-isolated preload IPC call. Electron main encrypts them with `safeStorage` and stores only encrypted bytes in the SQLite provider record. Keys are not returned by provider listing or sent into renderer events. NOVA LAB refuses to save a key when safe storage is unavailable. Deleting a provider deletes its encrypted credential. Do not paste keys into chat, project memory, or source files.

## Project context and external providers

No project files are shared by default. A user must enable sharing and select paths for each request. The main process limits paths to the selected project, filters known secret patterns and generated directories, and applies file and context size limits. These checks reduce accidental sharing but cannot detect every secret. Review selected files and the provider's data handling terms before sending.

## AI changes and execution

Conversation outputs do not directly call filesystem or shell tools. Code Studio previews an AI-proposed full-file replacement. A native approval dialog gates the write, and an existing target is backed up first. Project path traversal and external symlinks are rejected. File deletion and provider/model removal also require confirmation. The terminal remains a separate Phase 2 feature and asks approval for the exact command; approval is not an OS sandbox.

The Antigravity/OpenCode adapters start documented CLI commands using `spawn` with `shell:false` and a project working directory. CLI processes execute with the user's OS permissions and may have their own provider permissions. Review the CLI's authentication and trust settings before connecting it.

## Logs and limits

Task text/output and action summaries persist locally in SQLite. Provider keys are not intentionally logged, and known key patterns in HTTP error text are redacted. Avoid putting secrets in prompts because prompts may be persisted and may be sent to a cloud provider. Backups include prior file contents and must be protected like source code. Local app data and projects inherit the current OS account's filesystem protections.

Security guarantees are limited by Electron/OS behavior and the current implementation. Windows DPAPI and GUI approval flows require actual Windows testing, which was unavailable in the Phase 3 development environment.
