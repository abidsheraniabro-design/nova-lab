# Manager AI team

Open a project in **AI Team** and choose the **Manager Team** tab.

## Roster and leader

NOVA LAB seeds 20 manager agent profiles in SQLite: the original Google Antigravity, Claude, DeepSeek, and ChatGPT roles plus Manager AI 01–16. Each profile has its own provider assignment, model override, role, and capacity.

The **Team leader** dropdown lists enabled manager agents; only agents whose provider has passed a real connection test are connected and selectable. One connected manager is chosen as leader. The remaining enabled, connected managers are the workers for that run. The leader never receives delegated work itself.

A worker's **capacity** is the maximum number of work items it can receive in one run. Capacity is configurable from 1 to 5 and is persisted in the agent profile. The panel shows the number of connected workers, their total capacity, and the effective maximum of 20 work items per run.

If no manager has a verified provider connection, configure and test a provider first. If only one manager is connected, connect at least one more to serve as a worker.

## Delegation

1. Choose the team leader.
2. Write the team request.
3. Leave **Auto-approve completed results** unticked to review every result, or tick it to approve completed results automatically.
4. Select **Delegate to team**. The button is disabled until a connected leader, at least one connected worker, and a request are available.

The leader receives one planning request containing the user request, the selected leader role/instructions, and the worker roster with ids, roles, and capacities. It must return JSON with a summary and a `tasks` array. NOVA LAB validates the response and rejects invalid, empty, or workerless plans without inventing delegation.

Assignment rules:

- Preferred `workerId` values from the roster are respected while that worker has capacity remaining.
- If a preferred worker is full or unknown, the item is assigned to the connected worker with the lowest used-capacity ratio.
- Items beyond available capacity are dropped with a warning; a run has at most 20 items.
- Work items run sequentially through the shared queue (concurrency one), each as its own provider request.
- Only the request, role/instructions, and work item are sent. Project files are not attached; agents with their own file tools (CLI-backed Antigravity and OpenCode) can read and edit files inside the isolated workspace described below.

## Isolated workspaces

Every team run works outside the project folder:

- If the project root is a Git repository with at least one commit, NOVA LAB creates a detached Git worktree under its app-data directory (`team-workspaces/<runId>`).
- Otherwise it copies the project into that directory, skipping `node_modules`, `.git`, build/output folders, caches, virtual environments, symbolic links, and files over 5 MB. Copy workspaces are limited to 4,000 files and 200 MB; larger non-Git projects need a Git repository to use worktree isolation.

The leader and each worker run with the workspace as their working directory. The real project folder is not modified while the team works.

After each work item completes, NOVA LAB snapshots the workspace and compares it with the previous snapshot. Files that item added, modified, or deleted are attributed to that item only. Captured changes are stored in SQLite (`ai_team_item_files`, migration 7) with:

- path, status (`added`, `modified`, or `deleted`), and size;
- file contents and a bounded line diff for review;
- limits: up to 40 files, 512 KB per file, and 4 MB per item. Larger, binary, or excess files are flagged as truncated and are never auto-applied.

Timestamp-only changes with identical bytes and line-ending-only changes (CRLF vs LF) are ignored. Workspace directories are removed when the run completes, is cancelled, or on the next launch after a crash; captured changes remain in SQLite so they can still be reviewed and applied later.

## Reviewing results

Each completed item shows the worker's output and its approval state.

- By default, `approval_state` is `pending` and the item is shown as **Awaiting review**.
- **Approve** marks a completed result approved; **Reject** marks it rejected. Decisions are recorded in SQLite and the execution log.
- Auto-approval is applied only when the run was created with the option ticked. Those items start as approved (`auto_approved = 1`) and can still be rejected afterwards. Auto-approval is never inferred from a missing, string, or numeric value.
- When a result changed files, the item shows **Review N changed file(s)** with per-file diff previews.
- **Apply to project** appears only after the result is approved. It asks for confirmation, writes the captured files into the project, backs up replaced files, deletes removed files, and records `applied_at`. The applied result is then locked: it cannot be rejected or applied again.
- Rejecting a result never writes its files to the project.

The run's auto-approve flag and decision results are visible in run history. **Stop run** cancels the active or queued work and marks unfinished items cancelled.

Team runs, items, outputs, file changes, applications, and decisions are persisted in `ai_team_runs`, `ai_team_items`, and `ai_team_item_files` (migrations 6–7). Runs that were queued, planning, or running when the app closed are marked cancelled on the next launch, and leftover workspaces are removed.

## Limits

- Team results are text for review and approval-gated file changes; they are not automatically committed to Git, tested, or run on devices.
- Only agents with their own file tools edit workspace files. API-only agents return text results and produce no file changes.
- File changes are stored as full file contents, not patches. Overlapping changes from different items are applied in whatever order you apply them; the last applied content wins and existing files are backed up before each application.
- Symbolic links and dependency/build/cache folders are not copied into copy workspaces.
- File counts and sizes above the captured limits are flagged and must be handled manually.
- The planning request and each work item call the provider configured for that agent and may incur provider charges.
- Capacity limits this run's assignment count; it is not a measured model-quality or throughput score.
- Isolated workspaces are per run, not per agent or parallel; work items execute sequentially in the shared queue.
