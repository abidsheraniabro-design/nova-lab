# Release report

## Current verified release

- Release: [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1)
- Tag: `v0.2.1` (annotated tag object `ed74725827d611b42133bab42debd19e3de686e5`)
- Source commit: `ba77eac803ad1fc41ca32d255575ad6bf6d0dfa2`
- Source branches: `final-windows-release`, `phase-5-agent-workspaces`
- Successful Windows x64 release workflow (tag): [run 50810535023](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50810535023)
- Successful branch workflow for the same source commit: [run 50810515072](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50810515072)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.1/NOVA-LAB-Setup.exe) | 149,155,378 bytes | `a0ac6b35b0574c5d974fc52ff850a9a6216b2ed2cbed3eca10461b671dee46ab` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.1/NOVA-LAB-Portable.exe) | 126,550,265 bytes | `0c3b7573114955b78329a22a64bfa887d603fdced093e757b23e2539ff376a5f` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.1/SHA256SUMS.txt) | 175 bytes | `39379db68c299e10873ee9224553d56be866e7ed867ec730126083be741a313d` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing. Direct download URLs returned HTTP 200 with matching content lengths, and the downloaded checksum file matches the GitHub asset digest. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`): passed.
- `pnpm build`: passed on Windows runner and on the Android/Linux ARM64 host.
- `pnpm lint`: passed with no warnings on Windows runner and host.
- `pnpm test`: 75 tests passed across 13 test files on Windows, including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 74 passed and 1 platform-specific test skipped.
- New Isolated Agent Workspaces tests cover filtered copy workspaces, detached Git worktrees, subdirectory fallback to copy, per-item change capture and line diffs, deletion capture, apply-with-backup, startup cleanup, path traversal/Git-metadata rejection, CRLF-only and timestamp-only change filtering, workspace prompts, and migration 7 persistence/cascade.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.
- Note: the first `v0.2.1` tag run (`50810030095` at commit `50dcd60`) failed only on two Windows-specific test assertions (Git `autocrlf` CRLF checkout and a Windows temp-path alias). Commit `ba77eac` made CRLF-only changes ignored and the tests path/newline safe; the tag was moved to the fixed commit and republished, with both runs passing.

The smoke test does not inspect every UI screen or test a real user-data upgrade. The installer is unsigned because no code-signing certificate was configured. Real provider accounts and an interactive click-through of the Manager Team workspace isolation/apply flow on Windows/Electron were not available in this environment. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
