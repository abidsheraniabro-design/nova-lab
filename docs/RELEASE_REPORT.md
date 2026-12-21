# Release report

## Current verified release

- Release: [NOVA LAB v0.5.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.0)
- Tag: `v0.5.0` (annotated tag object `937340698c0ae61762c604b673c89e8fe4b822fa`)
- Source commit: `753669d0d81b1415eb8c0f242571c0373f5d797c`
- Source branches: `final-windows-release`, `phase-8-android-backend`
- Successful Windows x64 release workflow (tag): [run 50858337197](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50858337197)
- Successful branch workflow for the same source commit: [run 50857441413](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50857441413)
- Published: `2026-12-21T17:35:54Z` — published, not draft or prerelease, marked Latest.

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.0/NOVA-LAB-Setup.exe) | 149,180,842 bytes | `e453651d2fd38961b37016089943f0b00c722f45a71af77ff6b46987d0bd10d6` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.0/NOVA-LAB-Portable.exe) | 126,595,735 bytes | `202d8f89453e576107289a52c2491bb55750d3cdd4969c817273e2db7cc0007b` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.5.0/SHA256SUMS.txt) | 175 bytes | `75d7b3680082299b334c29c1f2c0c4f5a43a2adcd9ac58e6fc015215db05a3ae` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing. Direct download URLs and the checksum file are verified against GitHub asset digests. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation on the Windows runner (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `builder-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`, `git-services.cjs`, `dashboard-services.cjs`, `android-services.cjs`, `backend-services.cjs`): passed. Host `node --check` also passed for the changed and new modules, including `database.cjs`.
- `pnpm build`: passed on the Windows runner and on the Android/Linux ARM64 host (`tsc -b && vite build`).
- `pnpm lint`: passed with no warnings on the Windows runner and host.
- `pnpm test`: 131 tests passed across 20 test files on Windows, including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 130 passed and 1 platform-specific test skipped across 20 files (19 passed, 1 skipped).
- New v0.5.0 tests cover Android SDK discovery with fake SDK directory layouts (Linux and Windows wrappers, missing SDK state), signing input/alias validation, password environment indirection, secret scrubbing, signed output path derivation, Windows `cmd.exe` batch wrapping and unsafe-argument rejection, `apksigner` verify output parsing, backend spec normalization/type aliases/reserved-name rejection/limits/JSON answer parsing, deterministic generated file set, real SQLite CRUD against the generated server and client, the generated `node --test` suite, and migration 9 `android_signing_history` persistence/cascade.
- NSIS smoke test: install to a temporary path, executable/uninstaller presence, 12-second app process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade from v0.4.0. Real Android SDK/`apksigner`/`keytool` execution with a user keystore, interactive Electron GUI click-through of the signing and backend cards on Windows, live provider accounts returning backend plans, and real GitHub writes were not available in this environment. The installer is unsigned because no code-signing certificate was configured. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0) — commit `100dddd`; Git/GitHub source-control hub and live dashboard. Tag workflow run `50849342856` and branch run `50848101161` passed (114 tests across 18 files).
- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
