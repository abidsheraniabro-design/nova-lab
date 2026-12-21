import { describe, expect, it } from 'vitest'
import { reduceDesign } from '../src/design-state'

const screen = (): NovaBuilderScreen => ({
  id: 'screen', name: 'Home', width: 390, height: 844, components: [
    { id: 'group', type: 'container', parentId: null, position: 0, props: {} },
    { id: 'card', type: 'card', parentId: 'group', position: 0, props: { padding: 8 } },
    { id: 'label', type: 'text', parentId: 'card', position: 0, props: { text: 'Hello' } },
    { id: 'outside', type: 'button', parentId: null, position: 1, props: {} },
  ],
})

describe('visual builder tree operations', () => {
  it('deletes all descendants when deleting a nested group', () => {
    const next = reduceDesign(screen(), { type: 'delete', id: 'group' })
    expect(next.components.map(node => node.id)).toEqual(['outside'])
    expect(next.components[0].position).toBe(0)
  })

  it('duplicates a complete nested subtree with fresh ids and parent links', () => {
    let sequence = 0
    const next = reduceDesign(screen(), { type: 'duplicate', id: 'group', newId: () => `copy-${++sequence}` })
    expect(next.components.slice(4).map(node => [node.id, node.parentId])).toEqual([
      ['copy-1', null], ['copy-2', 'copy-1'], ['copy-3', 'copy-2'],
    ])
    expect(next.components.find(node => node.id === 'copy-3')?.props).toEqual({ text: 'Hello' })
  })

  it('rejects moving a group below one of its descendants', () => {
    const original = screen()
    const next = reduceDesign(original, { type: 'move', id: 'group', parentId: 'label', position: 0 })
    expect(next).toBe(original)
  })

  it('moves nodes into valid groups and reindexes siblings', () => {
    const next = reduceDesign(screen(), { type: 'move', id: 'outside', parentId: 'group', position: 0 })
    const moved = next.components.find(node => node.id === 'outside')
    expect(moved?.parentId).toBe('group')
    expect(moved?.position).toBe(0)
  })

  it('adds, updates, and clears per-breakpoint responsive overrides', () => {
    const original = screen()
    const added = reduceDesign(original, { type: 'responsive', id: 'outside', breakpointId: 'mobile', override: { width: 200, hidden: true } })
    expect(added.components.find(node => node.id === 'outside')?.responsive).toEqual({ mobile: { width: 200, hidden: true } })
    const updated = reduceDesign(added, { type: 'responsive', id: 'outside', breakpointId: 'tablet', override: { height: 64 } })
    expect(updated.components.find(node => node.id === 'outside')?.responsive).toEqual({
      mobile: { width: 200, hidden: true }, tablet: { height: 64 },
    })
    const cleared = reduceDesign(updated, { type: 'responsive', id: 'outside', breakpointId: 'mobile', override: null })
    expect(cleared.components.find(node => node.id === 'outside')?.responsive).toEqual({ tablet: { height: 64 } })
    expect(cleared.components.find(node => node.id === 'group')?.responsive).toBeUndefined()
  })

  it('clones responsive overrides on add and duplicate so edits stay independent', () => {
    const source: NovaBuilderScreen = {
      id: 'screen', name: 'Home', width: 390, height: 844, components: [
        { id: 'group', type: 'container', parentId: null, position: 0, props: {}, responsive: { mobile: { width: 300 } } },
        { id: 'child', type: 'text', parentId: 'group', position: 0, props: { text: 'Hi' }, responsive: { tablet: { hidden: true } } },
      ],
    }
    let index = 0
    const duplicated = reduceDesign(source, { type: 'duplicate', id: 'group', newId: () => `copy-${++index}` })
    expect(duplicated.components.find(node => node.id === 'copy-1')?.responsive).toEqual({ mobile: { width: 300 } })
    expect(duplicated.components.find(node => node.id === 'copy-2')?.responsive).toEqual({ tablet: { hidden: true } })
    expect(duplicated.components.find(node => node.id === 'copy-1')?.responsive).not.toBe(source.components[0].responsive)
    const added = reduceDesign(source, { type: 'add', component: { id: 'fresh', type: 'component', parentId: null, position: 0, props: { definitionId: 'd' }, responsive: { mobile: { width: 100 } } } })
    expect(added.components.find(node => node.id === 'fresh')?.responsive).toEqual({ mobile: { width: 100 } })
    expect(added.components.find(node => node.id === 'fresh')?.props.definitionId).toBe('d')
  })
})
