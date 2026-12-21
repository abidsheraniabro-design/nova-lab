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

- [ ] The new GitHub Actions workflow has not yet run on this branch.
- [ ] No genuine Windows installer or portable EXE has been produced or smoke-tested yet.
- [ ] No GitHub Release asset exists until a successful Windows tag workflow publishes it.
- [ ] Persistent multi-tab terminals, shell session recovery and secure per-session environment variables are not implemented.
- [ ] Android SDK Manager, signing configuration UI, EAS auth/build flows, APK signature verification and native Expo preview are not implemented.
- [ ] Full multi-screen Prompt-to-App generation, backend/database/test generation and dependency install orchestration are not implemented.
- [ ] Visual builder nested grouping, robust drag-resize, reusable component library and navigation runtime are incomplete.
- [ ] Worktree-based independent AI collaboration, leader recommendation, merge integration and conflict handling are not implemented.
- [ ] Screenshot-to-code, GitHub repository/PR/release management UI, game engine workflows and broad dependency catalog are not implemented.
- [ ] Windows first-run setup wizard and upgrade-preservation test are not implemented.
- [ ] Windows GUI launch is only covered by the planned CI smoke test, which itself must pass before claiming installer verification.
- [ ] GPU telemetry beyond NVIDIA `nvidia-smi`, fan sensors and generic temperature sensors are unavailable in current code.

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md), [RELEASE_REPORT.md](RELEASE_REPORT.md) and the Windows CI run for the current status.
