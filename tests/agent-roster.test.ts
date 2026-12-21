import { describe, expect, it } from 'vitest'
import { TEAM_ROSTER } from '../electron/agent-roster.cjs'

describe('Manager AI roster', () => {
  it('keeps the four original role profiles and adds sixteen manager agents', () => {
    expect(TEAM_ROSTER).toHaveLength(20)
    expect(TEAM_ROSTER.slice(0, 4).map(([id]) => id)).toEqual(['antigravity', 'claude', 'deepseek', 'chatgpt'])
    expect(TEAM_ROSTER.slice(4).map(([id]) => id)).toEqual(Array.from({ length: 16 }, (_, index) => `manager-${String(index + 1).padStart(2, '0')}`))
  })

  it('uses unique ids and non-empty names and responsibilities', () => {
    expect(new Set(TEAM_ROSTER.map(([id]) => id)).size).toBe(20)
    expect(new Set(TEAM_ROSTER.map(([, name]) => name)).size).toBe(20)
    expect(TEAM_ROSTER.every(([id, name, role]) => id.trim() && name.trim() && role.trim())).toBe(true)
  })
})
