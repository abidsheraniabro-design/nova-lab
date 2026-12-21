import { describe, expect, it } from 'vitest'
import {
  MAX_TEAM_CAPACITY,
  MAX_TEAM_TASKS,
  approvalAfterCompletion,
  buildLeaderPrompt,
  buildWorkerPrompt,
  clampCapacity,
  eligibleWorkers,
  parseLeaderPlan,
  resolveResultDecision,
  summarizeRun,
} from '../electron/team-workflow.cjs'

const roster = [
  { id: 'leader', name: 'Leader', role: 'Planning', capacity: 3, enabled: true, providerStatus: 'connected' },
  { id: 'w1', name: 'Worker One', role: 'Frontend', capacity: 2, enabled: true, providerStatus: 'connected' },
  { id: 'w2', name: 'Worker Two', role: 'Backend', capacity: 1, enabled: true, providerStatus: 'connected', instructions: 'Prefer tests.' },
  { id: 'offline', name: 'Offline Worker', role: 'QA', capacity: 4, enabled: true, providerStatus: 'not_connected' },
  { id: 'disabled', name: 'Disabled Worker', role: 'Docs', capacity: 4, enabled: false, providerStatus: 'connected' },
]

function json(value: unknown) {
  return JSON.stringify(value)
}

describe('Manager AI team capacity planning', () => {
  it('clamps capacities between one and five', () => {
    expect(clampCapacity(undefined)).toBe(1)
    expect(clampCapacity(0)).toBe(1)
    expect(clampCapacity(-3)).toBe(1)
    expect(clampCapacity('bad')).toBe(1)
    expect(clampCapacity(2.9)).toBe(2)
    expect(clampCapacity(99)).toBe(MAX_TEAM_CAPACITY)
  })

  it('keeps only enabled connected workers other than the selected leader', () => {
    const workers = eligibleWorkers(roster, 'leader')
    expect(workers.map(worker => worker.id)).toEqual(['w1', 'w2'])
    expect(workers.every(worker => worker.capacity >= 1 && worker.capacity <= MAX_TEAM_CAPACITY)).toBe(true)
    expect(eligibleWorkers(roster, 'w1').map(worker => worker.id)).toEqual(['leader', 'w2'])
  })

  it('builds a leader prompt with worker ids, roles, capacities, and the capacity limit', () => {
    const prompt = buildLeaderPrompt({ request: 'Ship a login page', leader: roster[0], workers: eligibleWorkers(roster, 'leader') })
    expect(prompt.maxTasks).toBe(3)
    expect(prompt.system).toContain('"workerId":"w1"')
    expect(prompt.system).toContain('"capacity":2')
    expect(prompt.system).toContain('at most 3 work items')
    expect(prompt.system).toContain('Do not assign work to yourself')
    expect(prompt.user).toContain('Ship a login page')
  })

  it('parses fenced JSON and preserves assignments that fit capacity', () => {
    const text = '```json\n' + json({
      summary: 'Split frontend and backend.',
      tasks: [
        { title: 'Build form', description: 'Create the login form.', workerId: 'w1' },
        { title: 'Add endpoint', description: 'Implement POST /login.', workerId: 'w2' },
        { title: 'Style page', description: 'Add responsive styles.', workerId: 'w1' },
      ],
    }) + '\n```'
    const plan = parseLeaderPlan(text, eligibleWorkers(roster, 'leader'))
    expect(plan.summary).toBe('Split frontend and backend.')
    expect(plan.items.map(item => item.workerId)).toEqual(['w1', 'w2', 'w1'])
    expect(plan.items.map(item => item.position)).toEqual([0, 1, 2])
    expect(plan.items[0]).toMatchObject({ title: 'Build form', description: 'Create the login form.' })
  })

  it('redistributes overflow and unknown workers without exceeding capacity', () => {
    const text = json({
      tasks: [
        { title: 'One', description: 'First', workerId: 'w1' },
        { title: 'Two', description: 'Second', workerId: 'w1' },
        { title: 'Three', description: 'Third', workerId: 'w1' },
        { title: 'Four', description: 'Fourth', workerId: 'missing-agent' },
      ],
    })
    const plan = parseLeaderPlan(text, eligibleWorkers(roster, 'leader'))
    expect(plan.items.map(item => item.workerId)).toEqual(['w1', 'w1', 'w2'])
    expect(plan.warnings[0]).toContain('1 extra work item')
  })

  it('matches workers by saved name and caps total work items at twenty', () => {
    const many = Array.from({ length: 25 }, (_, index) => ({ id: `worker-${index}`, name: `Worker ${index}`, role: 'General', capacity: 1, enabled: true, providerStatus: 'connected' }))
    const tasks = Array.from({ length: 25 }, (_, index) => ({ title: `Task ${index}`, description: `Do task ${index}`, workerId: `worker-${index}` }))
    const plan = parseLeaderPlan(json({ tasks }), many)
    expect(plan.items).toHaveLength(MAX_TEAM_TASKS)
    expect(new Set(plan.items.map(item => item.workerId)).size).toBe(MAX_TEAM_TASKS)
    expect(plan.warnings[0]).toContain('5 extra work item')
    const byName = parseLeaderPlan(json({ items: [{ description: 'Named worker task', workerId: 'worker two' }] }), eligibleWorkers(roster, 'leader'))
    expect(byName.items[0].workerId).toBe('w2')
  })

  it('rejects invalid, empty, or workerless plans instead of inventing delegation', () => {
    expect(() => parseLeaderPlan('I will do everything myself.', eligibleWorkers(roster, 'leader'))).toThrow(/valid JSON/)
    expect(() => parseLeaderPlan(json({ tasks: [] }), eligibleWorkers(roster, 'leader'))).toThrow(/empty work plan/)
    expect(() => parseLeaderPlan(json({ tasks: [{ description: 'x' }] }), [])).toThrow(/connected worker/)
    expect(() => parseLeaderPlan(json({ summary: 'No tasks' }), eligibleWorkers(roster, 'leader'))).toThrow(/tasks array/)
  })

  it('includes leader, request, and work item details in the worker prompt', () => {
    const worker = eligibleWorkers(roster, 'leader')[1]
    const prompt = buildWorkerPrompt({
      run: { request: 'Ship login', summary: 'Frontend then backend.' },
      leader: roster[0],
      worker,
      item: { position: 1, title: 'Add endpoint', description: 'Implement POST /login.' },
      total: 2,
    })
    expect(prompt.system).toContain('Prefer tests.')
    expect(prompt.user).toContain('Assigned work item 2 of 2: Add endpoint')
    expect(prompt.user).toContain('Frontend then backend.')
    expect(prompt.user).toContain('Implement POST /login.')
    expect(prompt.system).not.toContain('isolated workspace')
  })

  it('tells workers about their isolated workspace and tells the leader not to edit files', () => {
    const worker = eligibleWorkers(roster, 'leader')[1]
    const prompt = buildWorkerPrompt({
      run: { request: 'Ship login', summary: 'Frontend then backend.' },
      leader: roster[0],
      worker,
      item: { position: 0, title: 'Add endpoint', description: 'Implement POST /login.' },
      total: 1,
      workspace: { dir: '/tmp/team-workspaces/run-1', mode: 'worktree' },
    })
    expect(prompt.system).toContain('/tmp/team-workspaces/run-1')
    expect(prompt.system).toContain('Git worktree')
    expect(prompt.system).toContain('only applied to the project after the user approves')
    const leaderPrompt = buildLeaderPrompt({ request: 'Ship login', leader: roster[0], workers: eligibleWorkers(roster, 'leader') })
    expect(leaderPrompt.system).toContain('Do not create, edit, or delete any files while planning')
  })
})

describe('team result approval rules', () => {
  it('never auto-approves unless autoApprove is strictly true', () => {
    expect(approvalAfterCompletion(false)).toEqual({ approvalState: 'pending', autoApproved: false })
    expect(approvalAfterCompletion(undefined)).toEqual({ approvalState: 'pending', autoApproved: false })
    expect(approvalAfterCompletion('true')).toEqual({ approvalState: 'pending', autoApproved: false })
    expect(approvalAfterCompletion(1)).toEqual({ approvalState: 'pending', autoApproved: false })
    expect(approvalAfterCompletion(true)).toEqual({ approvalState: 'approved', autoApproved: true })
  })

  it('allows approve or reject only on completed results', () => {
    expect(resolveResultDecision({ decision: 'approve', status: 'completed', approvalState: 'pending' })).toEqual({ approvalState: 'approved', changed: true })
    expect(resolveResultDecision({ decision: 'reject', status: 'completed', approvalState: 'approved' })).toEqual({ approvalState: 'rejected', changed: true })
    expect(resolveResultDecision({ decision: 'reject', status: 'completed', approvalState: 'rejected' }).changed).toBe(false)
    expect(() => resolveResultDecision({ decision: 'approve', status: 'running', approvalState: 'pending' })).toThrow(/completed results/)
    expect(() => resolveResultDecision({ decision: 'maybe', status: 'completed', approvalState: 'pending' })).toThrow(/approve or reject/)
  })

  it('summarizes completed, partial, failed, and cancelled runs', () => {
    expect(summarizeRun({ items: [{ status: 'completed' }, { status: 'completed' }] })).toBe('completed')
    expect(summarizeRun({ items: [{ status: 'completed' }, { status: 'failed' }] })).toBe('partial')
    expect(summarizeRun({ items: [{ status: 'failed' }] })).toBe('failed')
    expect(summarizeRun({ cancelled: true, items: [{ status: 'completed' }] })).toBe('cancelled')
    expect(summarizeRun({ items: [{ status: 'completed' }, { status: 'cancelled' }] })).toBe('cancelled')
  })
})
