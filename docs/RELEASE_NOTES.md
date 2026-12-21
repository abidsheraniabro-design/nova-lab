# NOVA LAB v0.2.0 — Manager AI team

Adds a 20-agent Manager AI team workspace. Pick one connected manager as team leader; the leader splits your request into work items for the other connected managers according to each worker's capacity (1–5 items, maximum 20 per run). Work items run one at a time and every completed result waits for your **Approve** or **Reject** decision. Auto-approval is off by default and applies only when you tick **Auto-approve completed results** before delegating.

Team runs, work items, outputs, and approval decisions persist locally in SQLite. The release is built on a genuine Windows x64 GitHub Actions runner with production build, lint, automated tests, NSIS install/start/uninstall smoke testing, and SHA256 verification for the installer and portable executable.

NOVA LAB remains an early development workspace. Team results are text for review and are not automatically applied to project files. Read `docs/KNOWN_LIMITATIONS.md` and `docs/MANAGER_TEAM.md` for details. Provider requests require supported credentials and may incur provider charges; no paid AI service is required for the local automated test suite.
