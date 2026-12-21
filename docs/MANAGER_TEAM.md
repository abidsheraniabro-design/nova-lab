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
- Only the request, role/instructions, and work item are sent. Project files are not attached, and team results do not modify files or run commands.

## Reviewing results

Each completed item shows the worker's output and its approval state.

- By default, `approval_state` is `pending` and the item is shown as **Awaiting review**.
- **Approve** marks a completed result approved; **Reject** marks it rejected. Decisions are recorded in SQLite and the execution log.
- Auto-approval is applied only when the run was created with the option ticked. Those items start as approved (`auto_approved = 1`) and can still be rejected afterwards. Auto-approval is never inferred from a missing, string, or numeric value.
- The run's auto-approve flag and decision results are visible in run history. **Stop run** cancels the active or queued work and marks unfinished items cancelled.

Team runs, items, outputs, errors, and decisions are persisted in `ai_team_runs` and `ai_team_items` (migration 6). Runs that were queued, planning, or running when the app closed are marked cancelled on the next launch.

## Limits

- Team results are text for review; they are not automatically written to project files, terminal, Git, or devices.
- The planning request and each work item call the provider configured for that agent and may incur provider charges.
- Capacity limits this run's assignment count; it is not a measured model-quality or throughput score.
- Team work uses sequential shared-queue execution in the base project directory. Isolated Git worktrees, parallel workers, merge automation, and conflict resolution are not part of this release.
