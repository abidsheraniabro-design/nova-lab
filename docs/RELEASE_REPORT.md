# Release report

## Current verified release

- Release: [NOVA LAB v0.1.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.1)
- Tag: `v0.1.1`
- Source commit: `702942705906d336d7ef17a319e3179ec8f37450`
- Source branch: `final-windows-release`
- Successful Windows x64 release workflow: [run 50764723507](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50764723507)
- Successful Windows x64 branch workflow: [run 50764722671](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50764722671)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.1/NOVA-LAB-Setup.exe) | 149,135,788 bytes | `3c85d63d99df6fa2993916fc9a64b7e58e74f5220bb6cf14fee626ad141d381d` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.1/NOVA-LAB-Portable.exe) | 126,529,065 bytes | `49fe82d27efd090deefd5ae37aa0958803e3bb0121fcedd517243e1c0dd4d608` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.1/SHA256SUMS.txt) | 175 bytes | `da5c2c6f34a21d3ddae7020fa508c65733b0eaaec522b82fbc7cb81921a81f86` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation: passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 32 tests passed on Windows, including consecutive persistent PowerShell commands retaining global shell state.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed.

The smoke test does not inspect every UI screen or test a real user-data upgrade. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.
