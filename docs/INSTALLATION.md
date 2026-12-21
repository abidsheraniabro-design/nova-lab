# Installation

On a new user profile, NOVA LAB opens a local first-launch guide before the AI workspace. It reports the operating system family, architecture, logical CPU count, RAM, and the OS network hint. The network hint is not an internet connectivity or provider authentication test. The guide can open AI provider configuration or local development-tool detection; it downloads nothing automatically. Use the **Setup** button in the top bar to reopen it.

## Windows x64

The intended package is `NOVA-LAB-Setup.exe`, built by the repository's Windows x64 GitHub Actions workflow. Download it only from a verified GitHub Release asset once a release exists. Check the adjacent `SHA256SUMS.txt` against a locally calculated SHA256 hash before running it.

The NSIS installer supports choosing an install directory and creates Start Menu and desktop shortcuts. The app's SQLite database, project files, settings, provider credentials and backups are stored outside the install directory; the installer does not bundle Android SDKs, local model weights or WSL distributions. The portable build is `NOVA-LAB-Portable.exe` and should be treated as a separate convenience package, not as an installer.

NOVA LAB itself does not require a separate Node.js installation to start. Features that invoke Node, Git, Java, Android tools, WSL, WinGet or Ollama require those tools to be installed and detected. The current Environment workspace offers a limited Windows WinGet catalog; it is not a complete SDK installer.

On first launch, NOVA LAB opens AI Team. Create a local project, then use Providers to configure and test an official provider or use the local Ollama controls. No provider is preconnected. Cloud requests may incur provider charges.

## Current release status

See [RELEASE_REPORT.md](RELEASE_REPORT.md). A Linux renderer build is not proof that a Windows installer exists. Do not download an installer from workflow artifacts and treat it as a public release; use the published release assets only after workflow verification.
