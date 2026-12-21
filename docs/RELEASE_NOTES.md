# NOVA LAB — Windows x64 Release

This release packages the current NOVA LAB source as a Windows x64 NSIS installer and portable executable. It adds project-scoped persistent PowerShell, Command Prompt, WSL, and Bash terminal sessions with per-command native approval, streamed output, local history, and restart recovery state. The workflow runs automated tests including persistent PowerShell state, installs and launches the packaged app in a temporary runner directory, checks that the uninstaller is present, and calculates SHA256 checksums before publishing assets.

The app opens to AI Team. Create a local project and configure an official provider or local Ollama service when ready. Provider credentials, Windows hardware telemetry, WSL, Android SDK/ADB and project-specific build workflows depend on the host configuration.

This is an early release. Read the repository's `docs/KNOWN_LIMITATIONS.md` and `docs/INSTALLATION.md` before use. Windows CI smoke tests do not establish compatibility with every Windows device or external provider.
