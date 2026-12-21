# NOVA LAB v0.1.5 — First-launch setup

Adds a persistent first-launch guide with host summary and direct links to provider configuration and environment detection. The guide is local-only, does not download tools, and can be reopened from the top bar. Provider/API authentication and OS-reported network state remain distinct.

This release is not published yet. It should be considered released only after its tagged Windows x64 workflow passes installer smoke and public asset verification.

# NOVA LAB v0.1.4 — Builder reliability update

This source update fixes nested visual builder operations: group deletion is recursive, group duplication preserves nested children, and invalid cyclic moves are rejected. Automated tests cover these cases. It also records the verified v0.1.3 Windows release asset details in `docs/RELEASE_REPORT.md`.

The latest published Windows installer at the time of this source update remains v0.1.3. A new installer requires the v0.1.4 Windows tag workflow to pass before it is considered released.

# NOVA LAB v0.1.3 — Windows x64 Release

This release adds an explainable AI team leader recommendation in the shared project chat. The local heuristic uses task wording, project file extensions, saved agent roles and instructions, and actual provider connection state. The user chooses the leader; requests remain sequential. The recommendation does not measure model quality or create isolated branches/worktrees. Terminal, build, file write, and device operations remain separate NOVA LAB workflows with their own approvals.

The release is built on a genuine Windows x64 GitHub Actions runner. CI runs Electron syntax validation, the production build, lint, automated tests, an NSIS install/start/uninstall smoke test, and SHA256 verification for the installer and portable executable.

NOVA LAB remains an early development workspace. Read `docs/KNOWN_LIMITATIONS.md` and `docs/INSTALLATION.md` for incomplete features and platform verification limits. Provider requests require supported credentials and may incur provider charges. No paid AI service is required for the local automated test suite.
