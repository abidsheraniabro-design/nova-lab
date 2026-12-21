# Environment Manager

The Phase 4 Environment workspace detects several tools from PATH and checks a small Windows WinGet catalog for Git, Node.js LTS, Python, Ollama and Temurin JDK. Install/update/uninstall is delegated to WinGet after a native confirmation. Versions are read from the installed command or WinGet output. This UI currently does not retrieve trustworthy exact package sizes, provide pause/resume, verify manifest checksums itself, or install Android SDK components.

Android SDK, platform-tools, build-tools, command-line tools and configured Java are prerequisites for local Android builds. The APK workspace uses an existing project Gradle wrapper; it does not download or configure these dependencies. WSL distributions are managed with WSL commands on Windows and are not included in the app installer.

No package is silently installed at first launch. See [Android build notes](ANDROID_BUILD.md), [Linux Terminal](LINUX_TERMINAL.md) and [known limitations](KNOWN_LIMITATIONS.md).
