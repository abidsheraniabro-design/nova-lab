const MAX_TEAM_CAPACITY = 5
const MAX_TEAM_TASKS = 20

function clampCapacity(value) {
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number) || number < 1) return 1
  return Math.min(MAX_TEAM_CAPACITY, number)
}

function eligibleWorkers(agents, leaderId) {
  return (Array.isArray(agents) ? agents : [])
    .filter(agent => agent && agent.id !== leaderId && agent.enabled === true && agent.providerStatus === 'connected')
    .map(agent => ({ ...agent, capacity: clampCapacity(agent.capacity) }))
}

function buildLeaderPrompt({ request, leader, workers }) {
  const roster = workers.map(worker => ({
    workerId: worker.id,
    name: worker.name,
    role: worker.role,
    capacity: worker.capacity,
  }))
  const totalCapacity = Math.min(MAX_TEAM_TASKS, workers.reduce((sum, worker) => sum + worker.capacity, 0))
  const system = [
    `You are ${leader.name}, the selected team leader in NOVA LAB. Your responsibility is to divide the user's request into concrete work items for the available team workers.`,
    leader.role ? `Your saved role: ${leader.role}` : '',
    leader.instructions ? `Your saved instructions: ${leader.instructions}` : '',
    'Worker capacity is the maximum number of work items that worker may receive in this run. Never exceed a worker capacity. Workers are executed one at a time, in the order you list the work items.',
    'Return raw JSON only, without markdown fences or commentary. Use this exact shape:',
    '{"summary":"short plan summary","tasks":[{"title":"short title","description":"self-contained instructions for the worker","workerId":"worker id from the roster"}]}',
    `Create at most ${totalCapacity} work items. Use ONLY workerId values from this roster: ${JSON.stringify(roster)}`,
    'Do not claim the work is already completed. Do not assign work to yourself. Each work item must be actionable from its own description.',
    'Do not create, edit, or delete any files while planning. Your only output is the JSON plan.',
  ].filter(Boolean).join('\n')
  return {
    system,
    user: `Team request:\n${String(request).trim()}`,
    roster,
    maxTasks: totalCapacity,
  }
}

function buildWorkerPrompt({ run, leader, worker, item, total, workspace }) {
  const system = [
    `You are ${worker.name}, a team worker in NOVA LAB.`,
    worker.role ? `Your saved role: ${worker.role}` : '',
    worker.instructions ? `Your saved instructions: ${worker.instructions}` : '',
    'Complete only the work item assigned by the team leader. Return a concrete, self-contained result that the user can approve or reject. Do not claim files were modified, commands were run, or anything was tested unless you actually did it.',
    workspace?.dir
      ? `You are working in an isolated workspace for this run at ${workspace.dir} (${workspace.mode === 'worktree' ? 'Git worktree' : 'project copy'}). Do not modify files outside it. File changes you make there are captured for review and only applied to the project after the user approves the result and explicitly applies it.`
      : '',
  ].filter(Boolean).join('\n')
  const user = [
    `Team leader: ${leader.name}`,
    run.summary ? `Leader's plan summary: ${run.summary}` : '',
    `Overall user request:\n${run.request}`,
    `Assigned work item ${item.position + 1} of ${total}: ${item.title}`,
    item.description,
  ].filter(Boolean).join('\n\n')
  return { system, user }
}

function extractJson(text) {
  const raw = String(text ?? '').trim()
  const candidates = []
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) candidates.push(fenced[1])
  candidates.push(raw)
  const first = raw.indexOf('{')
  const last = raw.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(raw.slice(first, last + 1))
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate.trim())
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error('The team leader did not return a valid JSON work plan. No work was delegated.')
}

function cleanText(value, limit) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
}

function parseLeaderPlan(text, workers) {
  const roster = (Array.isArray(workers) ? workers : []).map(worker => ({
    ...worker,
    capacity: clampCapacity(worker.capacity),
  }))
  if (!roster.length) throw new Error('At least one connected worker is required before work can be delegated.')
  const parsed = extractJson(text)
  const rawItems = Array.isArray(parsed) ? parsed : parsed.tasks ?? parsed.items ?? parsed.workItems
  if (!Array.isArray(rawItems)) throw new Error('The team leader plan did not include a tasks array. No work was delegated.')
  const byId = new Map(roster.map(worker => [worker.id, worker]))
  const byName = new Map(roster.map(worker => [String(worker.name || '').toLowerCase(), worker]))
  const items = []
  // Parse a bounded slice so a malformed provider response cannot stall the main process.
  // Items beyond MAX_TEAM_TASKS are kept here only to report how many were dropped.
  for (const raw of rawItems.slice(0, MAX_TEAM_TASKS + 100)) {
    const source = typeof raw === 'string' ? { description: raw } : raw
    if (!source || typeof source !== 'object') continue
    const description = String(source.description ?? source.task ?? source.instructions ?? source.details ?? source.title ?? '').trim().slice(0, 4000)
    const title = cleanText(source.title ?? source.name ?? description, 160)
    if (!description) continue
    const hint = source.workerId ?? source.worker_id ?? source.agentId ?? source.agent_id ?? source.worker ?? source.assignedTo
    const preferred = typeof hint === 'string' ? byId.get(hint) ?? byName.get(hint.toLowerCase()) : undefined
    items.push({ title: title || description.slice(0, 160), description, preferredWorkerId: preferred?.id ?? null })
  }
  if (!items.length) throw new Error('The team leader returned an empty work plan. No work was delegated.')

  const warnings = []
  const totalCapacity = roster.reduce((sum, worker) => sum + worker.capacity, 0)
  const limit = Math.min(MAX_TEAM_TASKS, totalCapacity)
  if (items.length > limit) {
    warnings.push(`${items.length - limit} extra work item(s) were dropped to respect worker capacity.`)
    items.length = limit
  }

  const used = new Map(roster.map(worker => [worker.id, 0]))
  const assigned = []
  for (const item of items) {
    let worker = item.preferredWorkerId ? byId.get(item.preferredWorkerId) : null
    if (worker && used.get(worker.id) >= worker.capacity) worker = null
    if (!worker) {
      const available = roster
        .filter(candidate => used.get(candidate.id) < candidate.capacity)
        .sort((a, b) => (used.get(a.id) / a.capacity) - (used.get(b.id) / b.capacity)
          || used.get(a.id) - used.get(b.id)
          || roster.indexOf(a) - roster.indexOf(b))
      worker = available[0] || null
    }
    if (!worker) break
    used.set(worker.id, used.get(worker.id) + 1)
    assigned.push({ position: assigned.length, workerId: worker.id, title: item.title, description: item.description })
  }
  if (!assigned.length) throw new Error('No work items could be assigned within worker capacity.')
  const summary = cleanText(parsed.summary ?? parsed.overview ?? parsed.plan ?? '', 2000)
  return { summary, items: assigned, warnings }
}

function approvalAfterCompletion(autoApprove) {
  const automatic = autoApprove === true
  return { approvalState: automatic ? 'approved' : 'pending', autoApproved: automatic }
}

function resolveResultDecision({ decision, status, approvalState }) {
  if (decision !== 'approve' && decision !== 'reject') throw new Error('Decision must be approve or reject.')
  if (status !== 'completed') throw new Error('Only completed results can be approved or rejected.')
  const approvalStateOut = decision === 'approve' ? 'approved' : 'rejected'
  return { approvalState: approvalStateOut, changed: approvalState !== approvalStateOut }
}

function summarizeRun({ cancelled = false, items = [] }) {
  if (cancelled) return 'cancelled'
  const completed = items.filter(item => item.status === 'completed').length
  const failed = items.filter(item => item.status === 'failed').length
  const cancelledItems = items.filter(item => item.status === 'cancelled').length
  if (cancelledItems) return 'cancelled'
  if (failed === 0 && completed === items.length && completed > 0) return 'completed'
  if (completed > 0) return 'partial'
  return 'failed'
}

module.exports = {
  MAX_TEAM_CAPACITY,
  MAX_TEAM_TASKS,
  clampCapacity,
  eligibleWorkers,
  buildLeaderPrompt,
  buildWorkerPrompt,
  parseLeaderPlan,
  approvalAfterCompletion,
  resolveResultDecision,
  summarizeRun,
}
