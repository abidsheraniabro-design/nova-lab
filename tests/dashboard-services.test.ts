import { describe, expect, it } from 'vitest'
import { activityEntry, buildActivityFeed, summarizeAgents, summarizeOllama, summarizeProjects, summarizeTools } from '../electron/dashboard-services.cjs'

describe('Live dashboard summaries', () => {
  it('summarizes project archive counts and enabled connected agents', () => {
    expect(summarizeProjects([{ archived: false }, { archived: true }, { archived: false }])).toEqual({ total: 3, active: 2, archived: 1 })
    expect(summarizeProjects(null)).toEqual({ total: 0, active: 0, archived: 0 })
    expect(summarizeAgents([
      { enabled: true, providerStatus: 'connected' },
      { enabled: true, providerStatus: 'not_connected' },
      { enabled: false, providerStatus: 'connected' },
    ])).toEqual({ total: 3, enabled: 2, connected: 1 })
  })

  it('summarizes detected tools and Ollama states without inventing availability', () => {
    expect(summarizeTools([{ name: 'git', installed: true }, { name: 'gh', installed: false }, { name: 'node', installed: true }])).toEqual({
      total: 3, installed: 2, missing: ['gh'], installedNames: ['git', 'node'],
    })
    expect(summarizeTools(undefined)).toEqual({ total: 0, installed: 0, missing: [], installedNames: [] })
    expect(summarizeOllama({ status: 'connected', version: '0.5.1', models: [{}, {}], running: [{}] })).toMatchObject({ status: 'running', models: 2, running: 1, version: '0.5.1' })
    expect(summarizeOllama({ status: 'offline' }, { installed: true })).toMatchObject({ status: 'installed', models: 0, version: null })
    expect(summarizeOllama({ status: 'offline' }, { installed: false })).toMatchObject({ status: 'not_installed' })
  })

  it('builds a bounded, deduplicated, newest-first activity feed', () => {
    const entries = [
      activityEntry({ id: 'project:p1', kind: 'project', title: 'Project updated', detail: 'Demo', at: '2026-01-01T10:00:00Z' }),
      activityEntry({ id: 'build:1', kind: 'build', title: 'Android build completed', detail: 'Demo · debug', at: '2026-01-03T10:00:00Z' }),
      activityEntry({ id: 'git:1', kind: 'git', title: 'Commit created', detail: 'abc123 · fix', at: 'not-a-date' }),
      activityEntry({ id: 'project:p1', kind: 'project', title: 'Duplicate ignored', detail: 'Demo', at: '2026-01-05T10:00:00Z' }),
      activityEntry({ id: 'team:1', kind: 'team', title: 'Team run completed', detail: 'Demo · Ship it', at: '2026-01-02T10:00:00Z' }),
    ].filter(Boolean)
    expect(buildActivityFeed(entries, 2)).toEqual([
      { id: 'build:1', kind: 'build', title: 'Android build completed', detail: 'Demo · debug', at: '2026-01-03T10:00:00.000Z', projectId: null },
      { id: 'team:1', kind: 'team', title: 'Team run completed', detail: 'Demo · Ship it', at: '2026-01-02T10:00:00.000Z', projectId: null },
    ])
    expect(buildActivityFeed([], 5)).toEqual([])
    expect(activityEntry({ id: 'x', title: 'No date', at: '' })).toBeNull()
  })
})
