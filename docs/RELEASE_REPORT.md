# Release report

## Current verified release

- Release: [NOVA LAB v0.1.4 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.4)
- Tag: `v0.1.4`
- Source commit: `c1c17f87a9ae319325de63c01573c53393e37276`
- Source branch: `final-windows-release`
- Successful Windows x64 release workflow: [run 50782413246](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50782413246)
- Branch workflow for the same source commit: [run 50782372073](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50782372073) (failed due to an intermittent persistent PowerShell integration-test timeout; the release run passed the same test)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.4/NOVA-LAB-Setup.exe) | 149,141,031 bytes | `198dfcaac0f04daa96d032864e739d53a9e7480035c73f5ee84669f4d0753172` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.4/NOVA-LAB-Portable.exe) | 126,534,402 bytes | `a6fee0cbc6455364e7a793697550bc62ebbaa76ba6c323be4090b8d1ec72725b` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.4/SHA256SUMS.txt) | 175 bytes | `f172f7894bb5f65c046610b486836febaad12c09f918b961c72eede6c28cbd81` |

GitHub's release metadata reports these exact asset sizes and digests. The tag workflow downloaded the published assets and checked both executable hashes against the checksum file before passing.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron main/preload/service syntax validation: passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 47 tests passed across 9 files, 1 skipped on Windows.
- NSIS smoke test: install to temporary path, executable/uninstaller presence, application process lifetime, and uninstall all passed.
- Artifact existence, SHA256 generation, public upload, download, and checksum comparison: passed. The public checksum manifest was also downloaded and inspected.

The smoke test does not inspect every UI screen or test a real user-data upgrade. The installer is unsigned because no code-signing certificate was configured. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.
