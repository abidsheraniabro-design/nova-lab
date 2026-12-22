# Release report

## Current verified release

- Release: [NOVA LAB v0.6.0 — Agent CLI bridge + real terminal](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.6.0)
- Tag: `v0.6.0` (annotated tag object `199ce8aa355b2963611de6451166a9c98bae93e6`)
- Source commit: `a4144fd2df788480303ccabfb2bdc58f6edc95fc`
- Source branches: `v0.6.0-agent-cli-terminal`, `final-windows-release`
- Successful Windows x64 release workflow (tag): [run 50987904885](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50987904885)
- Successful branch workflow for the same source commit: [run 50986184517](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50986184517)
- Published: `2026-12-22T06:19:22Z` — published, not draft or prerelease, marked Latest.

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/NOVA-LAB-Setup.exe) | 156,161,647 bytes | `bf5ce1c84c7e555cc6bcaf431554c09f3a45db3164447fc2542e3a524725225f` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/NOVA-LAB-Portable.exe) | 130,667,630 bytes | `0c8750daef1458f2dab7d4e26fa158915318506c7d06ce73a874a5e533249ec7` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.6.0/SHA256SUMS.txt) | 175 bytes | `40b78eaaf2261dc6b466627058a166f118e0d92b136b788308f1f848938f189e` |

GitHub's release metadata reports these exact asset sizes and SHA-256 digests. The tag workflow downloaded the published assets and checked both executable hashes against `SHA256SUMS.txt`; the downloaded assets were also re-hashed locally and `sha256sum -c SHA256SUMS.txt` passed for both executables. The release is published, not a draft or prerelease, and is marked Latest.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on the Windows runner.
- Electron main/preload/service syntax validation on the Windows runner (16 files): `main.cjs`, `preload.cjs`, `phase4-services.cjs`, `builder-services.cjs`, `team-workflow.cjs`, `agent-roster.cjs`, `agent-workspaces.cjs`, `git-services.cjs`, `dashboard-services.cjs`, `android-services.cjs`, `backend-services.cjs`, `update-check.cjs`, `path-safety.cjs`, `agent-cli-discovery.cjs`, `agent-cli-bridge.cjs`, and `terminal-pty.cjs`: passed. Host `node --check` also passed for every file in `electron/*.cjs`.
- `pnpm build`: passed on the Windows runner and on the Android/Linux ARM64 host (`tsc -b && vite build`).
- `pnpm lint`: passed with no warnings on the Windows runner and host.
- `pnpm test`: on Windows, 24 test files passed with **169 passed | 6 skipped (175 tests)**, platform-specific skips only. On the Android/Linux ARM64 host, 23 files passed and 1 platform-specific file was skipped with **174 passed | 1 skipped (175 tests across 24 files)**.
- New v0.6.0 tests cover Agent CLI discovery with mocked PATH resolvers (asserting only `which`/`where.exe` run and no CLI is spawned), overrides and symlink-escape rejection, version-cache keying, launch and batch-argument construction, environment credential stripping, the bridge against a real fake Node.js JSON-RPC server (round-trip, streaming deltas, timeout, abort, errors, approval caching/denial, sanitized environment, concurrent creation, clean shutdown), Windows `.cmd` shim wrapping/taskkill behavior with a deterministic fake child, PTY shell specs and cwd rules, output redaction/bounding, and real host `node-pty` spawn/output/resize/exit/limits/cleanup.
- An earlier branch run ([50985775861](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50985775861)) failed three Windows path-equality assertions in the new PTY cwd tests because `os.tmpdir()` returned an 8.3 short path while canonicalization returned the long path. Canonicalization was unified on native `realpath` in `electron/path-safety.cjs` and `electron/terminal-pty.cjs` (commit `a4144fd`); both subsequent branch and tag runs passed.
- NSIS smoke test: silent install to a temporary path; presence of the application executable, uninstaller, and unpacked `resources/app.asar.unpacked/node_modules/node-pty/prebuilds/win32-x64/{pty.node,conpty.node,conpty_console_list.node}`; 12-second app startup; and uninstall all passed.
- Artifact existence, SHA-256 generation, public upload, download, and checksum comparison: passed.

### Not verified in this environment

- **Real agent CLI invocations and authentication:** stock `claude`, `codex`, `opencode`, `agy`, and `dsh` binaries were not installed. Upstream releases are not verified to accept `--nova-lab-bridge` or implement Nova Agent Bridge 1.0; a stock CLI that rejects the flag fails its bridge test with its own error/exit status. Real CLI sign-in/auth flows, quota/billing behavior, and leader/worker requests through a live CLI remain unverified. Automated bridge tests use a fake JSON-RPC echo server.
- **Real PTY in the packaged Windows GUI:** Windows CI verifies unpacked native files, app startup, and the existing PowerShell host-shell integration test, but does not open a live ConPTY/xterm.js terminal. Real PowerShell/Command Prompt/WSL sessions, resizing, and copy/paste on a physical Windows 11 desktop remain unverified. Host tests on Android/Linux do spawn real `node-pty` sessions.
- **Live provider/GitHub accounts and interactive Windows GUI click-through** of the new Agent CLIs and Terminal panels remain unverified. The installer and portable app are unsigned because no code-signing certificate is configured, so Windows may show an unknown publisher warning. Product scope still has substantial incomplete requirements; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). This is a real, downloadable Windows installer release, not a claim that the full master prompt has been completed.

## Previous verified releases

- [NOVA LAB v0.5.2 — Update check and manual download](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.2) — commit `aedf04d`; manual-download update checker. Tag workflow run `50958965740` and branch run `50957809615` passed (145 tests across 21 files).
- [NOVA LAB v0.5.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.5.0) — commit `753669d`; Android SDK/signing and Prompt-to-App backend generation. Tag workflow run `50858337197` and branch run `50857441413` passed (131 tests across 20 files).
- [NOVA LAB v0.4.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.4.0) — commit `100dddd`; Git/GitHub source-control hub and live dashboard. Tag workflow run `50849342856` and branch run `50848101161` passed (114 tests across 18 files).
- [NOVA LAB v0.3.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.3.0) — commit `fe8a6fd`; Visual Builder 2.0 with reusable components, navigation, responsive overrides, and assets. Tag workflow run `50824772425` passed (101 tests across 16 files).
- [NOVA LAB v0.2.1 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.1) — commit `ba77eac`; isolated agent workspaces with reviewable diffs and approval-gated apply. Tag workflow run `50810535023` passed (75 tests across 13 files).
- [NOVA LAB v0.2.0 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.2.0) — commit `7d56e7d`; Manager AI team with capacity-based delegation and Approve/Reject results. Tag workflow run `50804496137` passed (63 tests across 12 files).
- [NOVA LAB v0.1.5 — Windows x64 Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.5) — commit `0810d27`; persistent first-launch setup guide. Tag workflow run `50790956118` passed.
