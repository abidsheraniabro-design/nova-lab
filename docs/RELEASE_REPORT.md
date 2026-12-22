# Release report

## Current verified release

- Release: [NOVA LAB v0.5.2 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2)
- Tag: `v0.5.2` (annotated tag object `686ac9aec523901a1c132bb6b57c946f2fc84062`)
- Source commit: `aedf04d72c991a2935a409070d22cce6e6b76fee`
- Source branches: `final-windows-release`, `v0.5.2-update-check`
- Successful Windows x64 release workflow (tag): [run 50958965740](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50958965740)
- Successful branch workflow for the same source commit: [run 50957809615](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50957809615)
- Published: `2026-12-22T03:06:31Z` — published, not draft or prerelease, marked Latest.

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.2/NOVA-LAB-Setup.exe) | 149,183,254 bytes | `98ac9f33c52f9586a3470db0ebffaec11a835f7d9a3bd6951ab11c7eaaa61d89` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.2/NOVA-LAB-Portable.exe) | 126,601,344 bytes | `ed08ac4b74a62612bcb72c768737748ad028afd86a28171b5106c645edbc4f0f` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.2/SHA256SUMS.txt) | 175 bytes | `ad4f3c6e9195dfc8b3db39537f92ae651d91cf5581845525587e01f37c6f84a2` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against `SHA256SUMS.txt`; the downloaded assets were also re-hashed locally and matched the published GitHub digests and checksum file. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation on the Windows runner (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `builder-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`, `git-services.cjs`, `dashboard-services.cjs`, `android-services.cjs`, `backend-services.cjs`, `update-check.cjs`): passed. Host `node --check` also passed for the changed and new modules, including `database.cjs`.
- `pnpm build`: passed on the Windows runner and on the Android/Linux ARM64 host (`tsc -b && vite build`).
- `pnpm lint`: passed with no warnings on the Windows runner and host.
- `pnpm test`: 145 tests passed across 21 test files on Windows (both branch and tag runs), including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 144 passed and 1 platform-specific test skipped across 21 files (20 passed, 1 skipped).
- New v0.5.2 tests (`tests/update-check.test.ts`, 14 tests) use mocked fetch responses and fixture payloads with no real network calls. They cover newer/same/older versions, `v`-prefix stripping, the prerelease rule, malformed JSON, missing/invalid tags, HTTP 404, network failures, stalled-request timeout with abort, 24-hour cache skip/expiry/force refresh, error non-caching, release URL construction from the repository and validated tag despite a hostile `html_url`, and `update:open-release` URL allowlist acceptance/rejection.
- NSIS smoke test: install to a temporary path, executable/uninstaller presence, app process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade from v0.5.0. A live GitHub Releases API check from the packaged Windows Electron app, the `shell.openExternal` browser-open flow and operating-system browser handoff, interactive GUI verification of the sidebar update badge and Updates panel, and persisted 24-hour cache reuse across packaged-app relaunches were not available in this environment; update-check tests use mocked fetch responses. Real Android SDK/`apksigner`/`keytool` execution with a user keystore, interactive Electron GUI click-through of the signing and backend cards on Windows, live provider accounts returning backend plans, real GitHub writes, and live provider accounts were also not available. The installer is unsigned because no code-signing certificate was configured, so Windows may show an unknown publisher warning. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.5.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.0) — commit `753669d`; Android SDK/signing and Prompt-to-App backend generation. Tag workflow run `50858337197` and branch run `50857441413` passed (131 tests across 20 files).
- [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0) — commit `100dddd`; Git/GitHub source-control hub and live dashboard. Tag workflow run `50849342856` and branch run `50848101161` passed (114 tests across 18 files).
- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
