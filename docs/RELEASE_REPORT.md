# Release report

## Current verified release

- Release: [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0)
- Tag: `v0.4.0` (annotated tag object `e1892d75b06f58cb2f494a538ed3abe1b0ee8b0d`)
- Source commit: `100dddd224061764b2b7942a9de3944a66832175`
- Source branches: `final-windows-release`, `phase-7-git-dashboard`
- Successful Windows x64 release workflow (tag): [run 50849342856](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50849342856)
- Successful branch workflow for the same source commit: [run 50848101161](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50848101161)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.4.0/NOVA-LAB-Setup.exe) | 149,169,465 bytes | `4a89f0ba29ba2cef66343403df256ebc3a1c256587073cc6d0229fd66c7f6907` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.4.0/NOVA-LAB-Portable.exe) | 126,580,059 bytes | `3016a55026b5b92448450db828dcc2dc42de7628f2bb02fa79de03fb9bd7a27e` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.4.0/SHA256SUMS.txt) | 175 bytes | `db9f22731a426add8e138e646e35c0cb229376260442dd68b8e0c8e8323546d2` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing. Direct download URLs and the downloaded checksum file are verified against GitHub asset digests. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation on the Windows runner (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `builder-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`, `git-services.cjs`, `dashboard-services.cjs`): passed. Host `node --check` also passed for the changed and new modules, including `database.cjs` earlier.
- `pnpm build`: passed on the Windows runner and on the Android/Linux ARM64 host (`SourceControl` lazy chunk ~30.1 kB JS, `Dashboard` lazy chunk ~13.9 kB JS).
- `pnpm lint`: passed with no warnings on the Windows runner and host.
- `pnpm test`: 114 tests passed across 18 test files on Windows, including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 113 passed and 1 platform-specific test skipped across 18 files (17 passed, 1 skipped).
- New v0.4.0 tests cover Git/GitHub parsers and validators (porcelain status groups, conflicts, renamed paths, unborn/detached/gone headers, logs, branches, remotes, auth status without token material, repo/PR/issue/release JSON), Git/GitHub environment construction, bounded process output/timeouts/spawn failures, real temporary-repository Git output against the local CLI, dashboard project/agent/tool/Ollama summaries, and bounded deduplicated activity ordering.
- NSIS smoke test: install to a temporary path, executable/uninstaller presence, 12-second app process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade from v0.3.0. The installer is unsigned because no code-signing certificate was configured. Interactive Electron GUI click-through of the Git/GitHub hub and dashboard on Windows, real GitHub pull request mutation/push/pull against external credentials, and live provider accounts were not available in this environment. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
