# Release report

## Current verified release

- Release: [NOVA LAB v0.6.2 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.2)
- Tag: `v0.6.2` (annotated tag object `badd14a686f238aecd685f9833704c2de34268a2`)
- Source commit: `b8f6162ca3250cfd54afb9528da9b3d0c3b98140`
- Source branch: `v0.6.0-agent-cli-terminal`
- Successful Windows x64 release workflow (tag): [run 52082411856](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/52082411856)
- Published: `2026-12-27T08:44:54Z` — published, not draft or prerelease, marked Latest.

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.2/NOVA-LAB-Setup.exe) | 156,189,483 bytes | `93e7bfcb117c98d65e3c8d6e2dcb2a0d38dbab7ddf8ce5a09f53375dadc5439a` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.2/NOVA-LAB-Portable.exe) | 130,702,128 bytes | `b31d901ffc31d13247728cb02a23ddd6746fc76b1898cecabd6291e1e49a9ef0` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.2/SHA256SUMS.txt) | 175 bytes | `d008358d5be81479a5cfda50b30f5dad5a58b96bd8908f352b3c2c5c10e0a720` |

GitHub's release metadata reports these exact asset sizes and SHA-256 digests. The tag workflow downloaded the published assets and checked both executable hashes against `SHA256SUMS.txt`; `SHA256SUMS.txt` was also fetched and inspected from the published release. The release is published, not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation (including all new agent/OAuth/permission/installer modules), `pnpm build`, `pnpm lint`, and the full Vitest suite: passed on the Windows runner (`windows-latest`) — 27 test files passed, 188 tests passed, 6 platform-specific skipped.
- Host checks on the Android/Linux ARM64 device: `pnpm build`, `pnpm lint`, and `pnpm test` passed (26 passed + 1 skipped files, 193 passed + 1 skipped tests). One retry of the unrelated pre-existing `terminal-pty.test.ts` was needed under host load.
- NSIS smoke test: silent install, app launch, unpacked `node-pty` native module checks, and uninstall passed.
- Artifact existence, SHA-256 generation, public upload, download, and checksum comparison: passed.
- **Not verified in this environment:** real installs/downloads from official CLI endpoints (Claude Code, Codex, OpenCode), real browser sign-in/status flows for stock CLIs, live OAuth token exchange with real provider client IDs, real desktop screenshot capture, and physical Windows GUI click-through of the new Providers, approval cards, Cancel, and Agent settings UI. `agy`/`dsh` remain manual install; `dsh` uses token mode. The installer and portable EXE are unsigned, so Windows may show an unknown publisher warning.

## Previous verified releases

- [NOVA LAB v0.6.1 — Packaged renderer asset fix](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.1) — commit `e9958f4`; tag workflow run [52069189053](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/52069189053) passed; Setup 156,163,042 bytes (`d959db6b…`), Portable 130,665,646 bytes (`c715b391…`).
- [NOVA LAB v0.6.0 — Agent CLI bridge + real terminal](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0) — commit `a4144fd`; tag workflow run [50987904885](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50987904885) and branch run [50986184517](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50986184517) passed with 169 passed / 6 skipped on Windows, NSIS/portable packaging, installer smoke test, and checksum verification. Assets: Setup 156,161,647 bytes (`bf5ce1c8…`), Portable 130,667,630 bytes (`0c8750da…`), Checksums 175 bytes (`40b78eaa…`).
- [NOVA LAB v0.5.2 — Update check and manual download](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2) — commit `aedf04d`; manual-download update checker. Tag workflow run `50958965740` and branch run `50957809615` passed (145 tests across 21 files).
- [NOVA LAB v0.5.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.0) — commit `753669d`; Android SDK/signing and Prompt-to-App backend generation. Tag workflow run `50858337197` and branch run `50857441413` passed (131 tests across 20 files).
- [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0) — commit `100dddd`; Git/GitHub source-control hub and live dashboard. Tag workflow run `50849342856` and branch run `50848101161` passed (114 tests across 18 files).
- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
