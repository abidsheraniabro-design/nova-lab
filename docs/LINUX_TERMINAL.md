# Linux Terminal and WSL

On Windows, NOVA LAB uses the installed `wsl.exe` client. Open **Linux Terminal** to inspect WSL status, installed distributions and WSL versions, and the distribution names Microsoft advertises as online. Install, launch, stop, set-default, and unregister calls use `wsl.exe`; installation and unregister require explicit native approval. Unregister permanently removes the distribution filesystem. NOVA LAB does not silently install WSL or elevate itself.

On non-Windows Linux, the terminal uses `/bin/bash` on the host. On Windows, users can select PowerShell, Command Prompt, or an installed WSL distribution. NOVA LAB keeps up to four live shell processes and sends each approved command to its existing session, so shell state such as the current directory is preserved between commands. Output is streamed to the selected project terminal and command/output history is stored locally with common credential patterns redacted. Destructive and privilege escalation patterns receive an additional warning.

App shutdown terminates live sessions and marks their records interrupted; reopening one creates a new shell in its recorded working directory, rather than restoring the process. Full-screen terminal programs are not supported because sessions do not allocate a PTY. Commands run with the current user's OS permissions and the approval prompt is not an OS sandbox.

Example commands include `pwd`, `ls`, `git status`, `python --version`, `apt-cache search ...`, `df -h`, and user-written `sudo apt ...` operations. NOVA LAB never adds `sudo`; a typed elevated command is shown and must be approved. There is no interactive PTY, multiple persistent shells, streamed command output, package operation progress, apt GUI, or reliable package download-size query in this release.

The current environment is Android/Linux ARM64: actual WSL detection/install on Windows has not been run here. See [Microsoft WSL basic commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands).
