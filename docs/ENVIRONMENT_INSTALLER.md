# Environment detection and installer

**Environment** first runs version probes for common tools. On Windows it also queries a small WinGet catalog for Git, Node.js LTS, Python, Ollama, and Eclipse Temurin JDK. The reported available and installed versions come from WinGet's current configured source. Install, update and uninstall show the target package and command in a native approval dialog before invoking WinGet. The standard Windows package manager may show its own permission or source prompts; NOVA LAB does not bypass these.

WinGet remains responsible for its repository manifests, source trust and installer integrity. The NOVA LAB catalog does not claim exact download or installed size because the current metadata query does not reliably provide those values. Install/update progress is returned after the package command exits rather than streamed. Repair, pause/resume, installation path/cache controls, dependency planning, and signature inspection UI are not implemented.

WSL distributions are listed and installed through WSL's own `--list --online` / `--install` flows in **Linux Terminal**; they are separate from individual Linux packages. No distro or development tool is installed automatically. Non-Windows hosts do not receive fake WinGet/WSL statuses.
