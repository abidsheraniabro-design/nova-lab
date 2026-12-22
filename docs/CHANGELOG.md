# Changelog

The canonical changelog, including all earlier releases, is [../CHANGELOG.md](../CHANGELOG.md).

## 0.5.2 — Update check and manual download

- Adds a lightweight update check with no silent auto-update, no `electron-updater`, no installer execution, and no new runtime dependencies: **Tools → Updates** shows the current version, a **Check for updates** button, and manual-download messaging.
- Adds `electron/update-check.cjs` (unauthenticated GitHub Releases API request with `User-Agent`, 8-second timeout, no tokens or analytics), semver-safe comparison with a prerelease rule, structured non-throwing results, and a 24-hour cache for successful results.
- Adds narrow `update:check` / `update:open-release` IPC and preload methods. Release URLs are built from the fixed repository and validated tag; opening a URL requires HTTPS on `github.com` under `/abidsheraniabro-design/nova-lab/releases`.
- Adds a silent one-time app-start check with a sidebar update badge and a non-blocking Updates panel for update-available, up-to-date, and error states.
- Adds mocked-fetch tests for version comparison, prerelease handling, malformed JSON, HTTP/network errors, timeout, cache behavior, and URL allowlist rejection; adds the workflow syntax check and README/limitations/security docs. Live packaged-app API/browser-open/GUI verification remains user-side.
