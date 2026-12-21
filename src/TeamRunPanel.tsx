import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, Bot, Check, FileCode2, LoaderCircle, RefreshCw, Send, ShieldCheck, Square, ThumbsDown, ThumbsUp, Users } from 'lucide-react'

type TeamProps = {
  project: NovaProject
  agents: NovaAgent[]
  notify: (message: string) => void
  onAgentsChanged: () => Promise<void>
  onOpenProviders: () => void
}

const statusLabels: Record<string, string> = {
  queued: 'Queued',
  planning: 'Leader planning',
  running: 'Running',
  completed: 'Completed',
  partial: 'Partial',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

function clampCapacity(value: unknown) {
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number) || number < 1) return 1
  return Math.min(5, number)
}

function isActiveStatus(status: string) {
  return ['queued', 'planning', 'running'].includes(status)
}

function workspaceLabel(mode: string) {
  if (mode === 'worktree') return 'Git worktree'
  if (mode === 'copy') return 'Project copy'
  return ''
}

function approvalLabel(item: NovaTeamItem) {
  if (item.approvalState === 'approved') return item.autoApproved ? 'Auto-approved' : 'Approved'
  if (item.approvalState === 'rejected') return item.autoApproved ? 'Rejected (override)' : 'Rejected'
  return 'Awaiting review'
}

function decisionNote(item: NovaTeamItem) {
  if (item.autoApproved && item.approvalState === 'approved') return 'Auto-approved because auto-approve was ticked. Reject to override.'
  if (item.autoApproved && item.approvalState === 'rejected') return 'Auto-approve was enabled; you overrode it with reject.'
  if (item.approvalState === 'pending') return 'Waiting for your decision. Nothing is auto-approved.'
  if (item.approvalState === 'approved') return 'Approved by you.'
  return 'Rejected by you.'
}

export function TeamRunPanel({ project, agents, notify, onAgentsChanged, onOpenProviders }: TeamProps) {
  const projectId = project.id
  const [runs, setRuns] = useState<NovaTeamRun[]>([])
  const [selectedRunId, setSelectedRunId] = useState('')
  const [leaderId, setLeaderId] = useState('')
  const [request, setRequest] = useState('')
  const [autoApprove, setAutoApprove] = useState(false)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [deciding, setDeciding] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [openItemId, setOpenItemId] = useState('')
  const [itemFiles, setItemFiles] = useState<Record<string, NovaTeamItemFileDetail[]>>({})
  const [filesLoading, setFilesLoading] = useState('')
  const [applying, setApplying] = useState('')

  const loadRuns = useCallback(async () => {
    try {
      const items = await window.nova.ai.team.runs(projectId)
      setRuns(items)
      setSelectedRunId(current => current && items.some(run => run.id === current) ? current : items[0]?.id || '')
    } catch (error) {
      notify(String(error))
    }
  }, [projectId, notify])

  useEffect(() => {
    let active = true
    window.nova.ai.team.runs(projectId).then(items => {
      if (!active) return
      setRuns(items)
      setSelectedRunId(current => current && items.some(run => run.id === current) ? current : items[0]?.id || '')
    }).catch(error => {
      if (active) notify(String(error))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [projectId, notify])

  useEffect(() => window.nova.ai.team.onUpdate(event => {
    if (event.projectId === projectId) void loadRuns()
  }), [projectId, loadRuns])

  const connectedAgents = useMemo(() => agents.filter(agent => agent.enabled && agent.providerStatus === 'connected'), [agents])
  // Derive the active leader during render so a disconnect or roster refresh
  // immediately falls back to the first connected agent without an extra effect render.
  const activeLeaderId = connectedAgents.some(agent => agent.id === leaderId) ? leaderId : connectedAgents[0]?.id || ''
  const workers = useMemo(() => agents
    .filter(agent => agent.id !== activeLeaderId && agent.enabled && agent.providerStatus === 'connected')
    .map(agent => ({ ...agent, capacity: clampCapacity(agent.capacity) })), [agents, activeLeaderId])
  const capacityTotal = workers.reduce((sum, agent) => sum + agent.capacity, 0)
  const maxTasks = Math.min(20, capacityTotal)
  const connectedCount = connectedAgents.length
  const selectedRun = runs.find(run => run.id === selectedRunId) || runs[0] || null
  const canDelegate = Boolean(activeLeaderId && workers.length && request.trim() && !submitting)

  async function updateCapacity(agent: NovaAgent, capacity: number) {
    try {
      await window.nova.ai.agents.save({
        id: agent.id,
        providerId: agent.providerId,
        model: agent.model,
        enabled: agent.enabled,
        instructions: agent.instructions,
        maxContextChars: agent.maxContextChars,
        capacity,
      })
      await onAgentsChanged()
    } catch (error) {
      notify(String(error))
    }
  }

  async function delegate() {
    if (!activeLeaderId || submitting || !request.trim()) return
    setSubmitting(true)
    try {
      const run = await window.nova.ai.team.run({
        projectId,
        leaderId: activeLeaderId,
        request: request.trim(),
        autoApprove: autoApprove === true,
      })
      setRequest('')
      setAutoApprove(false)
      setSelectedRunId(run.id)
      await loadRuns()
      notify(`Team run started. ${run.autoApprove ? 'Completed results will be auto-approved.' : 'Each completed result will wait for your approval.'}`)
    } catch (error) {
      notify(String(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function decide(item: NovaTeamItem, decision: 'approve' | 'reject') {
    if (!selectedRun) return
    setDeciding(item.id)
    try {
      await window.nova.ai.team.decide({ runId: selectedRun.id, itemId: item.id, decision })
      await loadRuns()
    } catch (error) {
      notify(String(error))
    } finally {
      setDeciding('')
    }
  }

  async function toggleFiles(item: NovaTeamItem) {
    if (openItemId === item.id) {
      setOpenItemId('')
      return
    }
    setOpenItemId(item.id)
    if (itemFiles[item.id]) return
    setFilesLoading(item.id)
    try {
      const files = await window.nova.ai.team.files({ runId: item.runId, itemId: item.id })
      setItemFiles(current => ({ ...current, [item.id]: files }))
    } catch (error) {
      notify(String(error))
    } finally {
      setFilesLoading('')
    }
  }

  async function applyItem(item: NovaTeamItem) {
    if (!selectedRun || applying) return
    setApplying(item.id)
    try {
      const result = await window.nova.ai.team.apply({ runId: selectedRun.id, itemId: item.id })
      if (result.applied) notify(`Applied ${result.files.length} file(s) to the project. Backups were created for replaced files.`)
      await loadRuns()
    } catch (error) {
      notify(String(error))
    } finally {
      setApplying('')
    }
  }

  async function cancelRun() {
    if (!selectedRun || cancelling) return
    setCancelling(true)
    try {
      await window.nova.ai.team.cancel(selectedRun.id)
      await loadRuns()
    } catch (error) {
      notify(String(error))
    } finally {
      setCancelling(false)
    }
  }

  return <div className="team-workspace">
    <div className="team-controls">
      <section className="team-card">
        <div className="ai-section-title">
          <div><h2>Select team leader</h2><p>Choose one connected manager as leader. The remaining connected managers become team workers.</p></div>
          <span className="team-count"><Users size={13}/> {agents.length} manager agents</span>
        </div>
        <label className="team-leader-select"><span>TEAM LEADER</span>
          <select aria-label="Team leader" value={activeLeaderId} onChange={event => setLeaderId(event.target.value)}>
            <option value="">Choose a team leader</option>
            {agents.filter(agent => agent.enabled).map(agent => <option key={agent.id} value={agent.id} disabled={agent.providerStatus !== 'connected'}>
              {agent.name} · {agent.providerStatus === 'connected' ? agent.providerName || 'connected' : 'provider not connected'}
            </option>)}
          </select>
        </label>
        <div className="team-capacity-summary">
          <span><b>{workers.length}</b> connected workers</span>
          <span><b>{capacityTotal}</b> total worker capacity</span>
          <span><b>{maxTasks}</b> max work items per run</span>
        </div>
        {!connectedCount && <div className="team-note">
          <ShieldCheck size={14}/> No manager has a verified provider connection. <button className="secondary-btn" onClick={onOpenProviders}>Configure providers</button>
        </div>}
        {connectedCount === 1 && <div className="team-note">
          <ShieldCheck size={14}/> Connect at least one more manager as a worker. The leader does not assign work to itself.
        </div>}
        <label className="team-request-label">TEAM REQUEST
          <textarea aria-label="Team request" value={request} onChange={event => setRequest(event.target.value)} maxLength={20000} placeholder="Describe the goal. The leader will divide it into work items using each worker's capacity."/>
        </label>
        <label className={`team-auto-approve ${autoApprove ? 'enabled' : ''}`}>
          <input type="checkbox" checked={autoApprove} onChange={event => setAutoApprove(event.target.checked)}/>
          <span><b>Auto-approve completed results</b><small>{autoApprove ? 'On: every completed result is approved automatically. You can still reject it afterwards.' : 'Off by default: every completed result waits for your Approve or Reject decision.'}</small></span>
        </label>
        <div className="team-delegate-row">
          <small>Only your request, worker roles and capacities are sent. Workers run in an isolated workspace, so your project files stay untouched until you approve a result and apply its changes. Each work item is a separate provider request, runs one at a time, and may incur provider charges.</small>
          <button className="primary-btn" disabled={!canDelegate} onClick={() => void delegate()}>
            {submitting ? <LoaderCircle className="spin" size={14}/> : <Send size={14}/>} Delegate to team
          </button>
        </div>
      </section>
    </div>

    <section className="team-card team-roster">
      <div className="ai-section-title">
        <div><h2>Manager AI roster</h2><p>Capacity is the maximum number of work items a worker can receive in one team run (1–5).</p></div>
        <span className="team-count"><Bot size={13}/> {connectedCount} connected</span>
      </div>
      <div className="team-roster-grid">{agents.map(agent => {
        const connected = agent.enabled && agent.providerStatus === 'connected'
        const leader = agent.id === activeLeaderId
        return <article className={`team-agent ${leader ? 'leader' : ''} ${connected ? 'ready' : ''}`} key={agent.id}>
          <span className="team-agent-dot"/>
          <div className="team-agent-info">
            <b>{agent.name}</b>
            <small>{agent.role}</small>
            <small>{connected ? leader ? 'Team leader' : `Worker · ${agent.providerName || 'connected'}` : agent.enabled ? 'Connect provider to work' : 'Disabled'}</small>
          </div>
          {leader ? <span className="team-pill leader">Leader</span> : <label className="team-capacity">Capacity
            <select aria-label={`${agent.name} capacity`} value={clampCapacity(agent.capacity)} onChange={event => void updateCapacity(agent, Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>}
        </article>
      })}</div>
    </section>

    <section className="team-card team-runs">
      <div className="ai-section-title">
        <div><h2>Team results</h2><p>Review each completed result. Approve or reject it before relying on it. Auto-approval is used only when you tick the option above.</p></div>
        <div className="team-run-actions">
          <button className="secondary-btn" onClick={() => void loadRuns()}><RefreshCw size={13}/> Refresh</button>
          {selectedRun && isActiveStatus(selectedRun.status) && <button className="danger-btn" disabled={cancelling} onClick={() => void cancelRun()}>{cancelling ? <LoaderCircle className="spin" size={13}/> : <Square size={13}/>} Stop run</button>}
        </div>
      </div>
      {runs.length > 0 && <label className="team-run-picker">RUN HISTORY
        <select aria-label="Team run" value={selectedRun?.id || ''} onChange={event => setSelectedRunId(event.target.value)}>
          {runs.map(run => <option key={run.id} value={run.id}>{new Date(run.createdAt).toLocaleString()} · {statusLabels[run.status] || run.status} · {run.request.slice(0, 48)}</option>)}
        </select>
      </label>}
      {loading && !runs.length ? <div className="team-planning"><LoaderCircle className="spin" size={15}/> Loading team runs…</div>
        : selectedRun ? <div className="team-run">
            <div className="team-run-meta">
              <span className={`team-pill status ${selectedRun.status}`}>{statusLabels[selectedRun.status] || selectedRun.status}</span>
              <span className="team-pill">Leader: {selectedRun.leaderName}</span>
              <span className={`team-pill ${selectedRun.autoApprove ? 'warning' : 'manual'}`}>Auto-approve {selectedRun.autoApprove ? 'ON' : 'OFF'}</span>
              <span className="team-pill">{selectedRun.plannedCount} work item(s)</span>
              <span className="team-pill">{selectedRun.workerCount} workers · capacity {selectedRun.totalCapacity}</span>
              {selectedRun.workspaceMode !== 'none' && <span className="team-pill workspace"><ShieldCheck size={12}/> Isolated workspace · {workspaceLabel(selectedRun.workspaceMode)}</span>}
              <small>{new Date(selectedRun.createdAt).toLocaleString()}</small>
            </div>
            {selectedRun.workspaceMode !== 'none' && <div className="team-note">
              <ShieldCheck size={14}/> Workers ran in an isolated workspace, not in your project folder. File changes are captured per result. Approve a result, then use <b>Apply to project</b> to write its files; existing files are backed up first.
            </div>}
            <p className="team-run-request">{selectedRun.request}</p>
            {selectedRun.summary && <div className="team-run-summary"><b>Leader plan</b><p>{selectedRun.summary}</p></div>}
            {selectedRun.error && <div className="team-run-error">{selectedRun.error}</div>}
            {selectedRun.status === 'planning' && <div className="team-planning"><LoaderCircle className="spin" size={14}/> Team leader is dividing the work according to worker capacity…</div>}
            {selectedRun.status === 'queued' && <div className="team-planning"><LoaderCircle className="spin" size={14}/> Team run queued. The leader plans first, then workers run one at a time.</div>}
            {selectedRun.items.length > 0 && <div className="team-items">{selectedRun.items.map(item => <article className={`team-item ${item.status}`} key={item.id}>
              <header>
                <div><span className="team-item-num">{item.position + 1}</span><b>{item.title}</b><small>{item.workerName}</small></div>
                <div className="team-item-pills">
                  <span className={`team-item-status ${item.status}`}>{statusLabels[item.status] || item.status}</span>
                  {item.status === 'completed' && <span className={`approval-pill ${item.approvalState}`}>{approvalLabel(item)}</span>}
                </div>
              </header>
              <p className="team-item-desc">{item.description}</p>
              {item.status === 'running' && <div className="team-planning"><LoaderCircle className="spin" size={14}/> {item.workerName} is working on this item…</div>}
              {item.status === 'completed' && item.output && <pre className="task-output">{item.output}</pre>}
              {item.error && <div className="team-run-error">{item.error}</div>}
              {item.status === 'completed' && item.changedFileCount > 0 && <div className="team-files">
                <div className="team-files-head">
                  <button className="secondary-btn" onClick={() => void toggleFiles(item)}><FileCode2 size={13}/> {openItemId === item.id ? 'Hide' : 'Review'} {item.changedFileCount} changed file(s)</button>
                  {item.appliedAt ? <span className="team-pill applied"><Check size={12}/> Applied {new Date(item.appliedAt).toLocaleString()}</span>
                    : item.approvalState === 'approved' ? <button className="primary-btn" disabled={applying === item.id} onClick={() => void applyItem(item)}>
                        {applying === item.id ? <LoaderCircle className="spin" size={13}/> : <ArrowDownToLine size={13}/>} Apply to project
                      </button>
                      : <small>{item.approvalState === 'rejected' ? 'Rejected — these changes were not applied.' : 'Approve this result to enable Apply to project.'}</small>}
                </div>
                {item.changedFilesNote && <small className="team-files-note">{item.changedFilesNote}</small>}
                {openItemId === item.id && (filesLoading === item.id
                  ? <div className="team-planning"><LoaderCircle className="spin" size={13}/> Loading changed files…</div>
                  : <div className="team-file-list">{(itemFiles[item.id] || []).map(file => <details className="team-file" key={file.path}>
                      <summary><span className={`team-file-status ${file.status}`}>{file.status}</span> <code>{file.path}</code> <small>{file.size} bytes{file.truncated ? ' · not previewed' : ''}</small></summary>
                      {file.truncated ? <small>This file is too large or binary to preview or apply automatically. Apply is disabled for this result; review it in the workspace and apply it manually.</small>
                        : file.diffText ? <pre className="team-diff">{file.diffText}</pre> : <pre className="task-output">{file.content || '(empty file)'}</pre>}
                    </details>)}</div>)}
              </div>}
              {item.status === 'completed' && <div className="team-decisions">
                <button className={`team-approve ${item.approvalState === 'approved' ? 'chosen' : ''}`} disabled={deciding === item.id || item.approvalState === 'approved'} onClick={() => void decide(item, 'approve')}><ThumbsUp size={13}/> Approve</button>
                <button className={`team-reject ${item.approvalState === 'rejected' ? 'chosen' : ''}`} disabled={deciding === item.id || item.approvalState === 'rejected' || Boolean(item.appliedAt)} onClick={() => void decide(item, 'reject')}><ThumbsDown size={13}/> Reject</button>
                <small>{deciding === item.id ? <><LoaderCircle className="spin" size={12}/> Saving decision…</> : <><Check size={12}/> {item.appliedAt ? 'Applied to the project; this decision is locked.' : decisionNote(item)}</>}</small>
              </div>}
            </article>)}</div>}
          </div> : <div className="p4-empty">No team runs yet. Select a leader, write a request, then delegate the work.</div>}
    </section>
  </div>
}
