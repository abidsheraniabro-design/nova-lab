# Git, GitHub, and live dashboard

NOVA LAB v0.4.0 adds a source-control hub under **GitHub** and turns the **Dashboard** into a live view of local data. Both features use the machine's own tools and storage; there is no bundled Git server, GitHub token store, or hosted account.

## Source control hub

Open **GitHub** in the sidebar and choose a non-archived project.

- **Repository status** is read with `git status --porcelain=v1 -z --branch --untracked-files=all`. The hub detects staged, unstaged, untracked, renamed, and conflicted files. A project folder nested inside another repository is not treated as its own repository.
- **Initialize** runs `git init` after approval when the project folder is not a repository yet.
- **Changes** shows file groups and a read-only diff viewer for the selected file. Staging and unstaging require a native confirmation dialog. Conflicted files are shown separately; resolve them in your editor, then choose **Mark resolved** to stage the resolved file.
- **Commit** sends the message and staged files through a confirmation dialog. Git hooks configured in the repository may run during commit. Commit messages are limited to 5,000 characters.
- **History** shows up to 30 recent commits from the checked-out branch.
- **Branches** lists local branches, creates and switches to a new branch, and switches to existing local branches after confirmation. Remotes are listed read-only. Add a remote with `git remote add origin <url>` in Terminal first.
- **Pull** uses `git pull --ff-only` so NOVA LAB never creates a merge commit. Diverged or dirty working trees fail with Git's message and must be resolved manually.
- **Push** uses `git push -u <remote> <branch>` after approval and sets the upstream branch.

All mutating actions show a native dialog with the exact command and working directory before running. Cancelling makes no change. Git runs through `spawn` with `shell:false`, disables terminal prompts, uses bounded output and timeouts, and logs successful mutations to the local execution log. Project-relative paths are validated before diff/stage/unstage operations; traversal, absolute paths, drive paths, and `.git` metadata paths are rejected.

## GitHub CLI integration

The hub and dashboard read GitHub only through an installed, already-authenticated `gh` CLI:

- `gh auth status` supplies host, account, and token scopes. NOVA LAB never reads, stores, or displays the token itself.
- `gh repo view` resolves the GitHub repository linked to the project's Git remotes.
- Up to 20 open pull requests, 20 open issues, and 10 releases are listed from that repository.
- **Create pull request** runs `gh pr create` after a native confirmation showing the command, title, branches, and body. The head branch must already be pushed to GitHub.
- PR, issue, and release links open in the system browser; the Electron window only opens `https://` URLs externally.

If `gh` is missing or not signed in, the hub says so and shows the `gh auth login` instruction. There is no simulated connection state.

## Live dashboard

The **Dashboard** now loads real local metrics from the Electron main process:

- Active, total, and archived projects counted from SQLite.
- Manager agent totals, enabled profiles, and profiles with a connected provider from the local roster and provider tests.
- Development tools detected on PATH (Node.js, pnpm, npm, Python, Git, GitHub CLI, Java, Gradle, ADB, Ollama, OpenCode), including missing tools.
- Ollama state from the local HTTP API: running with model counts, installed but offline, or not installed.
- Git version, GitHub CLI authentication state, ADB device count/authorized count, and terminal session/command-history counts.
- A recent activity feed built from projects, team runs, AI tasks, Android builds, Linux command history, execution logs, and terminal logs.

The dashboard refreshes automatically every 20 seconds while visible, on returning to the tab, and on demand with **Refresh**. Failures keep the last successful snapshot visible with a timestamped error. Tool detection and `gh auth status` are cached for 60 seconds and ADB reads for 30 seconds to avoid repeated process launches. The bottom strip summarizes Terminal, GitHub, and Android state live.

## Limits and verification

- No Git merge/rebase/stash, remote add/remove, branch delete, clone, or automatic conflict resolution UI is included.
- Push/pull to real remotes depends on Git credentials and network access; GitHub writes depend on `gh` authentication and repository permissions.
- No physical Windows/Electron GUI runtime or real provider accounts were available in this development environment. Windows CI runs build, lint, tests, packaging, and installer smoke checks; screen-by-screen GUI approval flows and live GitHub PR creation still require user-side verification.
- See [SECURITY.md](SECURITY.md), [TESTING.md](TESTING.md), and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
