# Release report

## Current verified release

- Release: [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0)
- Tag: `v0.3.0` (annotated tag object `448831735f47b547c95a979954e5748a35d1e13e`)
- Source commit: `fe8a6fdef8215868f4d05856e3cef95e37d7945f`
- Source branches: `final-windows-release`, `phase-6-visual-builder-2`
- Successful Windows x64 release workflow (tag): [run 50824772425](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50824772425)
- Successful branch workflow for the same source commit: [run 50823479232](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50823479232)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.3.0/NOVA-LAB-Setup.exe) | 149,160,850 bytes | `72afe7f428e789db3c2546d011919304f44489704df2e56bab6bba7454a82da6` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.3.0/NOVA-LAB-Portable.exe) | 126,558,832 bytes | `9d59407a41e1aa65076db371e5b594d4714c6c1dd8e509eb82ed4decb0f68097` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.3.0/SHA256SUMS.txt) | 175 bytes | `7388194850ed479572ede9d2b01a04bd3cc77d1cc9a20c2cf8b62a8f9af294d0` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing. Direct download URLs and the downloaded checksum file are verified against GitHub asset digests. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation on the Windows runner (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `builder-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`): passed. Host `node --check` also passed for `database.cjs`.
- `pnpm build`: passed on the Windows runner and on the Android/Linux ARM64 host (`Phase4Workspace` lazy chunk ~56.9 kB JS).
- `pnpm lint`: passed with no warnings on the Windows runner and host.
- `pnpm test`: 101 tests passed across 16 test files on Windows, including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 100 passed and 1 platform-specific test skipped across 16 files.
- New Visual Builder 2.0 tests cover breakpoint/responsive normalization and restoration, reusable definition validation/expansion/missing placeholders/nesting caps, navigable React and React Native codegen with transpile diagnostics and media queries/`useWindowDimensions()`, parent-first persistence ordering, image asset MIME/filename helpers, save-queue debounce/flush/serialization/error/cancel behavior, responsive/clone design-state transitions, and migration 8 defaults/cascade.
- NSIS smoke test: install to a temporary path, executable/uninstaller presence, 12-second app process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade from v0.2.1. The installer is unsigned because no code-signing certificate was configured. Real provider accounts, live React Native/Expo or Android runtime testing of generated code, and an interactive click-through of the Visual Builder 2.0 flow on Windows/Electron were not available in this environment. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
