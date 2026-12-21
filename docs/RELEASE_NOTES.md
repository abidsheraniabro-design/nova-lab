# NOVA LAB v0.1.2 — Windows x64 Release

This update adds multi-screen Prompt-to-App design generation and navigable React or React Native source export. Screen background colors now persist in SQLite, with an additive migration that preserves existing projects. Generated source remains a review-and-approve operation.

The release is built on a genuine Windows x64 GitHub Actions runner. CI runs Electron syntax validation, the production build, lint, automated tests, an NSIS install/start/uninstall smoke test, and SHA256 verification for the installer and portable executable.

NOVA LAB is an early development workspace. The prompt flow generates screen schemas and a simple navigation shell; it does not generate a complete backend, database/API integrations, project dependencies, or automated app tests. Read `docs/KNOWN_LIMITATIONS.md` and `docs/INSTALLATION.md`. Provider requests require supported credentials and may incur provider charges. No paid AI service is required for the local automated test suite.
