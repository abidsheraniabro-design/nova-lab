# Final integration acceptance checklist

Status snapshot for the final integration branch. This is a verification checklist, not a claim that every requested product feature is implemented.

## Verified in the source/host

- [x] Phase 4 source starts from the reported Phase 4 commit, verified against the remote branch.
- [x] Linux-host `pnpm build`, `pnpm lint` and `pnpm test` run in the current checkout.
- [x] Existing AI workspace has a fixed composer below a scrollable message region.
- [x] Fresh launch routes to AI Team; a local project can be created directly there.
- [x] Windows x64 workflow definition builds NSIS and portable targets on `windows-latest` and has explicit artifact, smoke-test, hash and tagged-release steps.
- [x] Provider status is based on configured provider test results; no provider is preconnected.

## Incomplete or requiring actual Windows/runtime verification

- [x] Windows x64 Actions passed build, lint, 32 tests, NSIS install/start/uninstall smoke and SHA256 generation.
- [x] Tag `v0.1.1` published updated setup/portable EXEs and the SHA256 file; CI downloaded them and verified hashes.
- [x] Public URLs, exact sizes, checksums, workflow runs and source commit are in [RELEASE_REPORT.md](RELEASE_REPORT.md).
- [ ] Interactive visual inspection of all screens on a physical Windows 11 laptop was not performed.
- [ ] User-data preservation through an application upgrade was not tested.
- [x] Project-scoped persistent shell sessions, multiple tabs, streamed output, per-command approvals and interrupt status on restart are implemented. A restarted process cannot be restored; resume starts a new shell. Secure secret environment variables and PTY/TUI support remain unavailable.
- [ ] Android SDK Manager, signing configuration UI, EAS auth/build flows, APK signature verification and native Expo preview are not implemented.
- [ ] Full multi-screen Prompt-to-App generation, backend/database/test generation and dependency install orchestration are not implemented.
- [x] Visual builder supports nested groups, drag and drop, resize handles, dimensions, spacing and recursive layer display/code output.
- [x] Reusable component definitions (primitive-only trees, insert/update/delete-with-placeholder), multi-screen navigation codegen, responsive breakpoints/overrides, and project image asset binding/import are implemented in v0.3.0; see [VISUAL_APP_BUILDER.md](VISUAL_APP_BUILDER.md) for limits and remaining GUI verification.
- [ ] Worktree-based independent AI collaboration, leader recommendation, merge integration and conflict handling are not implemented.
- [ ] Screenshot-to-code, GitHub repository/PR/release management UI, game engine workflows and broad dependency catalog are not implemented.
- [ ] Windows first-run setup wizard and upgrade-preservation test are not implemented.
- [ ] Windows launch was process-smoke-tested in CI; screen-by-screen GUI inspection was not done.
- [ ] GPU telemetry beyond NVIDIA `nvidia-smi`, fan sensors and generic temperature sensors are unavailable in current code.

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md), [RELEASE_REPORT.md](RELEASE_REPORT.md) and the Windows CI run for the current status.
