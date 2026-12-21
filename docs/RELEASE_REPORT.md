# Release report

## Current verified release

- Release: [NOVA LAB v0.1.3 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.3)
- Tag: `v0.1.3`
- Source commit: `3b9fe21656adcd0d0bd3c66ba037f59fdaa928a9`
- Source branch: `final-windows-release`
- Successful Windows x64 release workflow: [run 50779221621](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50779221621)
- Branch workflow for the same source commit: [run 50778327145](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50778327145)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.3/NOVA-LAB-Setup.exe) | 149,140,372 bytes | `50d86042a27c4af88ff27aae9df210f23e19208295ebe46c856c881833d11772` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.3/NOVA-LAB-Portable.exe) | 126,532,885 bytes | `a80e097e13f1756d20153a10bfa70b84eedd12f84a34898ffe3602279261afbd` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.3/SHA256SUMS.txt) | 175 bytes | `e16e2731d22cf20656556b3341ab8e3a746470a3389e42b25e1537b693e34b5b` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation: passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 44 tests passed across 9 files on Windows.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed. The public checksum manifest was also downloaded and inspected.

The smoke test does not inspect every UI screen or test a real user-data upgrade. The installer is unsigned because no code-signing certificate was configured. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.
