# Hardware Monitor

Open **Hardware Monitor** and opt into each metric. CPU percentage is calculated from OS CPU time deltas (the first sample has no percentage); logical processor count comes from `os.cpus()`. RAM comes from `os.totalmem()` and `os.freemem()`. Disk totals and free bytes come from `statfs` for the application data volume. Reads are not returned when the corresponding metric permission is off.

On Windows, when NVIDIA `nvidia-smi` exists and GPU or temperature permission is enabled, NOVA LAB requests GPU name, utilization, used/total memory, and temperature. An absent binary, nonnumeric sensor value, AMD/Intel GPU or unsupported platform results in **Not Available**. Fan metrics are unavailable. No GPU or firmware controls are exposed.

Background monitoring is off until enabled and uses the configured interval (2 to 30 seconds). The short sample history is capped at 120 rows in local SQLite. Floating window requires its own toggle; the window can be hidden from its close control and reopened in the main app. Always-on-top preference is stored locally.

There is no 8 GB RAM guarantee, VRAM-based model fit estimate, provider inference GPU report, or automatic Ollama unload policy. Local model resource use must be checked against actual system behavior. NVIDIA metric paths have not been verified on Windows hardware in the current environment.
