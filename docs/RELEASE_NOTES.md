# NOVA LAB v0.2.1 — Isolated agent workspaces

Every Manager AI team run now works in an isolated workspace outside your project folder: a detached Git worktree when the project root is a Git repository with commits, or a filtered project copy otherwise. Workers never edit your project files directly.

After each work item, NOVA LAB captures the files that item added, modified, or deleted and stores a bounded line diff for review. Results show an **Isolated workspace** badge and a **Review changed files** panel. **Apply to project** appears only after you approve a result, asks for confirmation, backs up replaced files, and locks the applied result from rejection. Rejected results never touch project files. Workspaces are cleaned up when a run ends or on next launch after a crash.

The release is built on a genuine Windows x64 GitHub Actions runner with production build, lint, automated tests, NSIS install/start/uninstall smoke testing, and SHA256 verification for the installer and portable executable.

NOVA LAB remains an early development workspace. API-only agents return text results and produce no file changes; CLI-backed agents (Antigravity, OpenCode) edit files inside the workspace. Read `docs/KNOWN_LIMITATIONS.md` and `docs/MANAGER_TEAM.md` for details. Provider requests require supported credentials and may incur provider charges; no paid AI service is required for the local automated test suite.
