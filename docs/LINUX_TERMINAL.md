# Linux Terminal and WSL

On Windows, NOVA LAB uses the installed `wsl.exe` client. Open **Linux Terminal** to inspect WSL status, installed distributions and WSL versions, and the distribution names Microsoft advertises as online. Install, launch, stop, set-default, and unregister calls use `wsl.exe`; installation and unregister require explicit native approval. Unregister permanently removes the distribution filesystem. NOVA LAB does not silently install WSL or elevate itself.

On non-Windows Linux, the terminal uses `/bin/bash` on the host and labels the session Native Linux. On Windows, choosing an installed distribution runs the command inside that actual WSL distro. A native confirmation displays the command, environment and working directory for every one-shot command. Destructive and privilege escalation patterns receive an additional warning. Output, command, working directory, distro and exit status are stored locally.

Example commands include `pwd`, `ls`, `git status`, `python --version`, `apt-cache search ...`, `df -h`, and user-written `sudo apt ...` operations. NOVA LAB never adds `sudo`; a typed elevated command is shown and must be approved. There is no interactive PTY, multiple persistent shells, streamed command output, package operation progress, apt GUI, or reliable package download-size query in this release.

The current environment is Android/Linux ARM64: actual WSL detection/install on Windows has not been run here. See [Microsoft WSL basic commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands).
