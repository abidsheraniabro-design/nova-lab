function summarizeProjects(projects) {
  const items = Array.isArray(projects) ? projects : []
  const archived = items.filter(item => Boolean(item?.archived)).length
  return { total: items.length, active: items.length - archived, archived }
}

function summarizeAgents(agents) {
  const items = Array.isArray(agents) ? agents : []
  return {
    total: items.length,
    enabled: items.filter(agent => Boolean(agent?.enabled)).length,
    connected: items.filter(agent => Boolean(agent?.enabled) && agent?.providerStatus === 'connected').length,
  }
}

function summarizeTools(items) {
  const tools = Array.isArray(items) ? items : []
  const installed = tools.filter(tool => Boolean(tool?.installed))
  return {
    total: tools.length,
    installed: installed.length,
    missing: tools.filter(tool => !tool?.installed).map(tool => String(tool?.name || 'tool')),
    installedNames: installed.map(tool => String(tool?.name || 'tool')),
  }
}

function summarizeOllama(state, { installed = false } = {}) {
  if (state?.status === 'connected') {
    const models = Array.isArray(state.models) ? state.models.length : 0
    const running = Array.isArray(state.running) ? state.running.length : 0
    return {
      status: 'running',
      models,
      running,
      version: state.version ? String(state.version) : null,
      message: `Ollama ${state.version || ''} is responding on the local API.`.replace(/\s+/g, ' ').trim(),
    }
  }
  if (installed) {
    return {
      status: 'installed',
      models: 0,
      running: 0,
      version: null,
      message: 'Ollama is installed but its local API is not responding.',
    }
  }
  return {
    status: 'not_installed',
    models: 0,
    running: 0,
    version: null,
    message: 'Ollama was not detected on PATH.',
  }
}

function parseTimestamp(value) {
  const time = Date.parse(String(value ?? ''))
  return Number.isFinite(time) ? time : 0
}

function buildActivityFeed(entries, limit = 8) {
  const max = Math.max(1, Math.min(20, Number(limit) || 8))
  const seen = new Set()
  const items = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || !entry.id || !entry.title || !entry.at) continue
    const key = String(entry.id)
    if (seen.has(key)) continue
    seen.add(key)
    const time = parseTimestamp(entry.at)
    if (!time) continue
    items.push({
      id: key,
      kind: String(entry.kind || 'project'),
      title: String(entry.title),
      detail: String(entry.detail || ''),
      at: new Date(time).toISOString(),
      projectId: entry.projectId ? String(entry.projectId) : null,
      _time: time,
    })
  }
  items.sort((left, right) => right._time - left._time || left.id.localeCompare(right.id))
  return items.slice(0, max).map(({ _time, ...entry }) => entry)
}

function activityEntry({ id, kind, title, detail = '', at, projectId = null }) {
  if (!id || !title || !at) return null
  const time = parseTimestamp(at)
  if (!time) return null
  return {
    id: String(id),
    kind: String(kind || 'project'),
    title: String(title),
    detail: String(detail).replace(/\s+/g, ' ').trim().slice(0, 180),
    at: new Date(time).toISOString(),
    projectId: projectId ? String(projectId) : null,
  }
}

module.exports = {
  summarizeProjects,
  summarizeAgents,
  summarizeTools,
  summarizeOllama,
  buildActivityFeed,
  activityEntry,
}
