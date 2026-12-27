# Release report

## Current verified release

- Release: [NOVA LAB v0.6.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.1)
- Tag: `v0.6.1` (annotated tag object `69532d97fbd517877c3981f186d711abc52e0113`)
- Source commit: `e9958f48dc6eb11983e1df2057bc5b3f8dfa7323`
- Source branch: `v0.6.0-agent-cli-terminal`
- Successful Windows x64 release workflow (tag): [run 52069189053](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/52069189053)
- Published: `2026-12-27T06:38:46Z` — published, not draft or prerelease, marked Latest.

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.1/NOVA-LAB-Setup.exe) | 156,163,042 bytes | `d959db6baf4e9ba247f70c45a31881a1805cade4d1cc69483cb57f95a86b16cf` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.1/NOVA-LAB-Portable.exe) | 130,665,646 bytes | `c715b3916f25e54750f2e6085c9bc0ed7cba3d86c375633b2b40b29890217e54` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.1/SHA256SUMS.txt) | 175 bytes | `50f3b33dcd61b381e885bd1c950fcffad0b4bba66464503f897a3d8332270c8e` |

GitHub's release metadata reports these exact asset sizes and SHA-256 digests. The tag workflow downloaded the published assets and checked both executable hashes against `SHA256SUMS.txt`; the downloaded assets were also re-hashed locally and `sha256sum -c SHA256SUMS.txt` passed for both executables. The release is published, not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation, `pnpm build`, `pnpm lint`, and the full Vitest suite (including the new `tests/build-config.test.ts` regression test): passed on the Windows runner (`windows-latest`).
- Host checks on the Android/Linux ARM64 device: `pnpm build` and `pnpm lint` passed; `pnpm test` passed 177 tests with 1 platform-specific skip across 25 files.
- NSIS smoke test: silent install, app launch, unpacked `node-pty` native module checks, and uninstall passed.
- Artifact existence, SHA-256 generation, public upload, download, and checksum comparison: passed.
- **Not verified in this environment:** live GUI click-through of the packaged Windows app on a physical Windows desktop, real PTY sessions in the packaged Windows GUI, and real stock agent CLI invocations/authentication. The installer and portable EXE are unsigned, so Windows may show an unknown publisher warning.

## Previous verified releases

- [NOVA LAB v0.6.0 — Agent CLI bridge + real terminal](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0) — commit `a4144fd`; tag workflow run [50987904885](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50987904885) and branch run [50986184517](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50986184517) passed with 169 passed / 6 skipped on Windows, NSIS/portable packaging, installer smoke test, and checksum verification. Assets: Setup 156,161,647 bytes (`bf5ce1c8…`), Portable 130,667,630 bytes (`0c8750da…`), Checksums 175 bytes (`40b78eaa…`).
- [NOVA LAB v0.5.2 — Update check and manual download](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2) — commit `aedf04d`; manual-download update checker. Tag workflow run `50958965740` and branch run `50957809615` passed (145 tests across 21 files).
- [NOVA LAB v0.5.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.0) — commit `753669d`; Android SDK/signing and Prompt-to-App backend generation. Tag workflow run `50858337197` and branch run `50857441413` passed (131 tests across 20 files).
- [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0) — commit `100dddd`; Git/GitHub source-control hub and live dashboard. Tag workflow run `50849342856` and branch run `50848101161` passed (114 tests across 18 files).
- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
