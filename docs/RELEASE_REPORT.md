# Release report

## Current verified release

- Release: [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0)
- Tag: `v0.2.0` (annotated tag object `571d352e46d72035611fafc34f2abf91713b61fb`)
- Source commit: `7d56e7dff4d183b93068e617959f13fdbe7c6c34`
- Source branches: `final-windows-release`, `phase-5-manager-team`
- Successful Windows x64 release workflow: [run 50804496137](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50804496137)
- Successful branch workflow for the same source commit: [run 50802847224](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50802847224)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.0/NOVA-LAB-Setup.exe) | 149,148,344 bytes | `718ad86a90831ed70f9f3db7993178b580cd26883b252996ce821a369f7a518a` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.0/NOVA-LAB-Portable.exe) | 126,543,697 bytes | `1c1239621a28df07ca0c181415ce66a34c64b106086303cd485de39e2017e4c8` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.2.0/SHA256SUMS.txt) | 175 bytes | `fa2c9b1a742237241d789e0957627f0c04e772054a862c7acc510cfbc8e0dba9` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing. Direct download URLs returned HTTP 200 with matching content lengths. The release is published, is not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation (`main.cjs`, `preload.cjs`, `phase4-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`): passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 63 tests passed across 12 test files on Windows, including the persistent PowerShell host-shell integration test. On the Android/Linux ARM64 host, 62 passed and 1 platform-specific test skipped.
- New Manager AI team tests cover the 20-profile roster, capacity clamping, capacity-aware assignment/overflow, leader plan validation, approval defaults, explicit auto-approval, approve/reject transitions, and migration 6 persistence/cascade.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade. The installer is unsigned because no code-signing certificate was configured. Real provider accounts and an interactive click-through of the Manager Team flow on Windows/Electron were not available in this environment. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.
