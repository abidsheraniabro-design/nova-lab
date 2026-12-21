# Known limitations

NOVA LAB is an early-stage development workspace and does not meet the entire final master prompt yet.

- Manager AI team delegations use 20 seeded manager profiles with configurable per-worker capacity (1–5 items) and execute work items sequentially. Team results are text for review only: they are not written to project files, applied to a Git worktree, merged, or run on devices.
- AI collaboration is sequential in one conversation. The local heuristic team-leader recommendation and user selection are implemented, and the Manager Team tab adds capacity-based work delegation with per-result approval. There is no per-agent worktree/branch isolation, parallel execution, automatic code integration, or conflict-aware merge flow.
- Prompt-to-App can save multiple AI-generated screens and generate a navigable React/React Native app source file for review. Backend/API/database scaffolding, tests, dependency installation, and screenshot-to-code remain incomplete.
- Visual Builder supports nested container groups via drag and drop, recursive layer display and deletion, subtree duplication, pointer resizing, and generated spacing/dimension styles. Reusable component definitions, navigation routing between screens, responsive breakpoint rules, and Windows GUI interaction testing remain incomplete.
- Preview runs an existing web dev script. It does not manage Expo Go, React Native native preview or EAS builds.
- Terminal sessions persist as live PowerShell, Command Prompt, Bash, or WSL shell processes and are project-scoped. Output/history are bounded and common credential assignments are redacted before SQLite persistence. App restart interrupts a live shell; “resume” opens a new shell rather than restoring the process. There is no PTY, so full-screen TUI programs are not supported. Secret environment variables are not exposed as a dedicated secure session feature.
- Android tools are detected but not installed/configured by a SDK Manager. Gradle builds use an existing wrapper. Signing setup, reliable APK signature checks, device launch and EAS build integration are not implemented.
- The WinGet catalog is small and does not show actual package size, support pause/resume, validate package signatures in NOVA LAB, or provide repair/path controls.
- Hardware metrics include OS CPU/RAM/disk and NVIDIA telemetry where `nvidia-smi` works. Other GPU vendors, generic temperature, fans and transparent overlay behavior are not implemented.
- The first-launch guide reports host basics and links to provider/tool setup, but it does not yet perform a full compatibility diagnosis, authenticate Antigravity, probe internet reachability, or install dependencies.
- GitHub source management and UI actions (clone/push/PR/merge) are not implemented as a full in-app workflow. The final release workflow uses GitHub Actions and a repository-scoped `GITHUB_TOKEN`.
- Windows packaging, persistent PowerShell command execution, and basic NSIS install/start/uninstall have passed on a genuine Windows x64 GitHub Actions runner. Screen-by-screen GUI interaction on a physical Windows 11 laptop and upgrade-preservation testing remain unverified.
- Native final iOS builds require Apple's macOS/Xcode toolchain. EAS cloud services require an Expo account and may incur charges.
- No installer, SDK, model or hosting cost is asserted as free. Provider billing and cloud build terms remain with the provider.
