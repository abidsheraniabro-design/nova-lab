# Release report

## Current status

The final integration branch contains a Windows x64 build-and-release workflow. At the time this report was written, that workflow and a version-tagged release have not yet been verified. Therefore there is no verified installer download URL, release asset size, or release checksum to report.

## Required evidence before release claims

1. A successful `Windows x64 build and release` Actions run on the version tag.
2. CI logs showing locked install, build, lint, tests, NSIS install/start/uninstall smoke checks and artifact hash generation.
3. A GitHub Release whose assets include `NOVA-LAB-Setup.exe`, `NOVA-LAB-Portable.exe` and `SHA256SUMS.txt`.
4. Successful workflow download of each asset and matching SHA256 verification.
5. A recorded remote source commit and tag.

After the tag run succeeds, replace this status with the actual release page, direct asset URLs, byte sizes, SHA256 values, workflow run URL, tag and commit. A local Linux build or source push is not a Windows release.

## Windows confidence boundary

The workflow's NSIS smoke script installs into a temporary folder, checks the app executable and uninstaller, launches the app for 12 seconds, and uninstalls it. It does not verify the first-launch wizard, database preservation across an upgrade, every settings screen, provider authentication or hardware-specific integrations. The smoke test itself must pass before the installer is called smoke-tested.
