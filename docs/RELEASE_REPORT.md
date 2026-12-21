# Release report

## Verified release

- Release: [NOVA LAB — Windows x64 Initial Release](https://github.com/abidsheraniabro-design/nova-lab/releases/tag/v0.1.0)
- Tag: `v0.1.0`
- Source commit at the tag: `de3c2ef8f10c59979f4bbf4e08c1d43d5e42ef7e`
- Successful Windows x64 workflow: [run 50756794880](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50756794880)
- Successful branch packaging run: [run 50755606762](https://github.com/abidsheraniabro-design/nova-lab/actions/runs/50755606762)

### Release assets

| Asset | Download | Exact size | SHA256 |
| --- | --- | ---: | --- |
| Setup | [NOVA-LAB-Setup.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.0/NOVA-LAB-Setup.exe) | 149,132,458 bytes (142.2 MiB) | `bad128731bb4c47efc44ed4c8bb4fca61ee860aed0e70358344a4e1d9f83bc83` |
| Portable | [NOVA-LAB-Portable.exe](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.0/NOVA-LAB-Portable.exe) | 126,524,456 bytes (120.6 MiB) | `fc519496e44e0174dc3e23c927f55f70ea918c3eedc79afeac5fc168cb01e6da` |
| Checksums | [SHA256SUMS.txt](https://github.com/abidsheraniabro-design/nova-lab/releases/download/v0.1.0/SHA256SUMS.txt) | 175 bytes | `114795e929cf6ef79ffbe4d204651b3dedbf710d6a4c4598fb89cff9e7af44e8` |

The tagged Windows run created the Release, downloaded all three published assets back from GitHub, compared both executable hashes to `SHA256SUMS.txt`, and passed. The checksum file was also downloaded directly from the public Release endpoint and matched GitHub release-asset metadata.

## Verification results

- Locked `pnpm install --frozen-lockfile`: passed on Windows runner.
- Electron entry-point syntax check: passed.
- `pnpm build`: passed on Windows runner.
- `pnpm lint`: passed on Windows runner.
- `pnpm test`: 28 tests passed across 7 files on Windows runner.
- NSIS smoke test: install to a temporary path, executable/uninstaller presence, 12-second app process lifetime, and uninstall all passed.
- Artifact existence, nonzero size, SHA256 generation, public upload, download and checksum comparison: passed.

The smoke test does not interactively inspect every screen or verify user-data preservation through an upgrade. It proves the package can install, start the app process and uninstall in the runner environment.

## Windows confidence boundary

The full product acceptance list remains incomplete; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). A genuine downloadable Windows installer is available even though broader product features need more development.
