# Release report

## Current verified release

- Release: [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5)
- Tag: `v0.1.5`
- Source commit: `0810d27feb113f7d49f88b17a75262dae2eac19a`
- Source branch: `final-windows-release`
- Successful Windows x64 release workflow: [run 50790956118](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50790956118)
- Successful branch workflow for the same source commit: [run 50786735269](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50786735269)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.5/NOVA-LAB-Setup.exe) | 149,141,646 bytes | `42a93ff812dbf45bf0b09b491a85ff202202e533d412b68ece89a2489c8c53a4` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.5/NOVA-LAB-Portable.exe) | 126,534,482 bytes | `669dcd7eda7216132f683dc9bafa4934b7cc111f1307e953c1399e14e2a63bf9` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.5/SHA256SUMS.txt) | 175 bytes | `ca205109904ec7815479461989d37c6dde36955b6b6922d88fb0284317d27cc9` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation: passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 48 tests passed across 9 files, 1 skipped on Windows.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed. The public checksum manifest was also downloaded and inspected.

The smoke test does not inspect every UI screen or test a real user-data upgrade. The installer is unsigned because no code-signing certificate was configured. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.
