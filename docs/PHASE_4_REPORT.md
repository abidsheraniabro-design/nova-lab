# Phase 4 report — Visual, Linux, Hardware, Android

Branch base: verified Phase 3 commit `26e8e5a9ad750f15c0e918004be88357d12c5f48`.

## Implemented

- SQLite migration 3 for builder, terminal, environment, Android build, preview, and opt-in hardware history/settings records.
- Lazy-loaded visual screen builder with project persistence, nested group drag-and-drop, recursive layers, pointer resize handles, dimensions/spacing, edit properties, reorder, duplicate/delete, undo/redo, React/React Native source generation, and approval-gated source export with backup.
- Prompt-to-screen request through the configured Phase 3 AI profile; generated JSON is validated and stored as visual components.
- Actual project web dev-script preview, with output stream and explicit command approval.
- ADB discovery, authorized/unauthorized status, metadata probes, TCP connect, APK install, logcat, ADB restart, and confirmed package uninstall.
- Gradle-wrapper APK debug/release task with command approval, bounded output log, persisted build history, and output file/ZIP signature check.
- WSL2 Windows-only detect/list/install/stop/default/unregister routes; Linux shell command runner uses actual WSL on Windows or native bash on Linux with approval and persistent history. The first approved command starts a stopped WSL distro.
- OS CPU, RAM, and disk readings with independent toggles; optional bounded background samples and floating window; NVIDIA GPU/VRAM/temperature via `nvidia-smi` when available.
- On-demand Ollama inference resource confirmation; it uses only enabled telemetry permissions, displays actual model file size if Ollama returns it, and does not infer RAM requirements or GPU acceleration.
- Executable detection and approved WinGet install/upgrade/uninstall for a curated catalog (Git, Node.js LTS, Python, Ollama, Temurin JDK).
- Tests and platform documentation.

## Known implementation limits

- This is a real first slice, not the full acceptance list. The builder uses a fixed component catalog and supports nesting by dropping components into container-like nodes. Reusable component definitions, multi-screen navigation codegen, project image asset binding/import, and responsive breakpoint codegen were added in v0.3.0 (see [VISUAL_APP_BUILDER.md](VISUAL_APP_BUILDER.md) for limits); a full React Native project scaffold remains incomplete. Generated components need integration into an existing app. React Native source generation is text/code output and is not executed in NOVA LAB's preview. Pointer resizing is implemented but has not received Windows GUI interaction testing.
- Prompt-to-App now generates multiple editable screen schemas and a navigation shell in a single React or React Native app file. It does not generate backend/database architecture, tests, dependencies, multi-file patches, or an automatic check/fix cycle. A configured Phase 3 provider is required; no fake answer is substituted.
- Embedded preview starts a real `pnpm dev`/`npm run dev` script. It does not ensure a script exists, and native app/Expo preview is not implemented. The user can inspect process output and stop the server.
- WSL service calls could not be tested on Windows here. WSL installation may invoke Windows' own privilege flow. Persistent PowerShell shell state and Windows packaging are now tested by GitHub Actions. Terminal sessions do not allocate a PTY and cannot restore a process after app restart. Package size estimation, apt GUI management and Linux package history UI are unavailable.
- ADB API and Gradle paths were mocked/unit-reviewed only. Wi-Fi TCP connect is present; Android wireless pairing flow, device screenshot, launch/install UI details, SDK installation, secure signing configuration UI, EAS cloud builds, APK package metadata extraction, and build cancellation are not implemented. A ZIP header check is only a basic output check.
- Hardware CPU/RAM/disk readings use OS APIs. GPU and VRAM are only implemented for NVIDIA `nvidia-smi` on Windows. AMD, Intel integrated GPU metrics, fans, and generic temperature sensors are unavailable. No AI model auto-unload or resource-aware model estimation is implemented.
- WinGet reports package versions/installed state, not reliable exact byte sizes in this implementation. No package pause/resume, repair, cache path, download integrity UI, or path customization is included. Package source and signature handling remain WinGet's responsibility.
- Windows 11, WSL, WinGet, DPAPI, floating window, ADB, APK build and real phone were not available for runtime testing on this Android/Linux ARM64 host.

## Verification

See [TESTING.md](TESTING.md) for the commands and results run in this host. Fixture-based tests are not hardware/Windows compatibility proof.

## Windows 11 checklist

1. On Windows 11 x64, install NOVA LAB and open each Phase 1–4 workspace.
2. Test migration from a copy of the Phase 3 user-data SQLite file.
3. Verify WinGet detection and approved package installation with a non-critical package; inspect the package publisher and WinGet prompt.
4. Test `wsl --list --verbose`, install a test distro with Windows' supported prompt, run `pwd`/`ls`, and verify command logging and cancellation limitations.
5. Test CPU/RAM/disk metrics, then NVIDIA GPU telemetry if available; confirm AMD/Intel and absent NVIDIA show unavailable.
6. Verify floating monitor open, topmost, hide/reopen, and settings persistence.
7. Test ADB with a disposable Android phone, USB authorization, and Wi-Fi TCP connection; install a known debug APK and inspect logcat.
8. Build a disposable Gradle project using its wrapper, verify the APK in outputs and install it. Confirm release signing remains configured only in project-owned secure settings.
9. Start and stop a real web project preview; inspect server and runtime console output.

## Official references

- Microsoft [WSL basic commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands)
- Android [ADB](https://developer.android.com/tools/adb)
- Android [command-line APK builds](https://developer.android.com/build/building-cmdline)
- WinGet [package manager documentation](https://learn.microsoft.com/en-us/windows/package-manager/winget/)
