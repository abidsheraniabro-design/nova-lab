# Building Windows packages

## Reproducible CI build

`.github/workflows/windows-release.yml` uses a real GitHub-hosted Windows x64 runner. It installs the pnpm lockfile, validates Electron JavaScript, runs `pnpm build`, `pnpm lint` and `pnpm test`, then asks electron-builder for the x64 NSIS and portable targets. The workflow verifies the expected EXE files, runs a silent NSIS install/start/uninstall smoke test, computes SHA256 hashes, and uploads build artifacts.

Pushes to `final-windows-release` produce workflow artifacts. A `v*` tag runs the same checks and, only after all steps pass, creates a GitHub Release with the installer, portable EXE and checksum file. The workflow downloads the published assets and compares their hashes before it succeeds. It uses the automatically provided `GITHUB_TOKEN`; no release token is stored in the repository.

## Local Windows build

On Windows 11 x64 with Node 22 and pnpm 10:

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm test
pnpm exec electron-builder --win nsis portable --x64 --publish never
```

The resulting paths should be `release/NOVA-LAB-Setup.exe` and `release/NOVA-LAB-Portable.exe`. Verify both exist, calculate SHA256, install to a disposable directory, launch, and uninstall before distribution. CI success is a packaging and smoke-test result; it does not validate every hardware, provider, Android, WSL or first-run workflow.

Release procedure: push source to `final-windows-release`, verify its CI run, push a version tag such as `v0.1.0`, then verify the tag run and download/asset checks. Do not create the tag while the source branch checks are failing.
