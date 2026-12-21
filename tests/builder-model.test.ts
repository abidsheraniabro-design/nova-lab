import { describe, expect, it } from 'vitest'
import {
  countNodes,
  definitionComponents,
  definitionPreviewLabel,
  flattenAllInstances,
  flattenSubtreeForDefinition,
  responsiveOverride,
} from '../src/builder-model'

const node = (id: string, type: string, parentId: string | null, position: number, extra: Partial<NovaBuilderNode> = {}): NovaBuilderNode => ({
  id, type, parentId, position, props: {}, ...extra,
})

const definitions: NovaBuilderDefinition[] = [
  {
    id: 'badge',
    projectId: 'p',
    name: 'Status Badge',
    description: '',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    components: [
      node('wrap', 'container', null, 0, { props: { padding: 4 } }),
      node('dot', 'icon', 'wrap', 0, { props: { text: '●' }, responsive: { mobile: { hidden: true } } }),
    ],
  },
]

describe('reusable component tree model', () => {
  it('flattens a selected subtree and nested instances into primitives with prefixed ids', () => {
    const components: NovaBuilderNode[] = [
      node('card', 'card', null, 0, { props: { padding: 8 }, responsive: { tablet: { width: 500 } } }),
      node('title', 'text', 'card', 0, { props: { text: 'Title' } }),
      node('badge-instance', 'component', 'card', 1, { props: { definitionId: 'badge' } }),
      node('outside', 'button', null, 1, { props: { label: 'Outside' } }),
    ]
    const tree = flattenSubtreeForDefinition(components, 'card', definitions)
    expect(tree.every(item => item.type !== 'component')).toBe(true)
    expect(tree.map(item => [item.id, item.parentId, item.position])).toEqual([
      ['card', null, 0],
      ['title', 'card', 0],
      ['badge-instance~wrap', 'card', 1],
      ['badge-instance~dot', 'badge-instance~wrap', 0],
    ])
    expect(tree[0].responsive).toEqual({ tablet: { width: 500 } })
    expect(tree[3].responsive).toEqual({ mobile: { hidden: true } })
    expect(tree[3].props).toEqual({ text: '●' })
    expect(responsiveOverride(tree[0], 'tablet')).toEqual({ width: 500 })
  })

  it('allows a reusable instance itself to become a new reusable component', () => {
    const components = [node('status', 'component', null, 0, { props: { definitionId: 'badge' } })]
    expect(flattenSubtreeForDefinition(components, 'status', definitions).map(item => item.id)).toEqual([
      'status~wrap', 'status~dot',
    ])
  })

  it('rejects missing selections and missing nested definitions', () => {
    const components = [node('broken', 'component', null, 0, { props: { definitionId: 'missing' } })]
    expect(() => flattenSubtreeForDefinition(components, 'nope', definitions)).toThrow(/Select a component/)
    expect(() => flattenSubtreeForDefinition(components, 'broken', definitions)).toThrow(/missing reusable component/)
  })

  it('flattens every root instance and copies responsive data', () => {
    const components: NovaBuilderNode[] = [
      node('first', 'component', null, 0, { props: { definitionId: 'badge' } }),
      node('second', 'text', null, 1, { props: { text: 'Plain' }, responsive: { mobile: { hidden: true } } }),
    ]
    const flat = flattenAllInstances(components, definitions)
    expect(flat.map(item => item.id)).toEqual(['first~wrap', 'first~dot', 'second'])
    expect(flat[2].responsive).toEqual({ mobile: { hidden: true } })
    expect(countNodes(flat)).toBe(3)
  })

  it('looks up definition components and preview labels', () => {
    expect(definitionComponents(definitions, 'badge')?.map(item => item.id)).toEqual(['wrap', 'dot'])
    expect(definitionComponents(definitions, 'missing')).toBeNull()
    expect(definitionPreviewLabel(definitions, 'badge')).toBe('Status Badge')
    expect(definitionPreviewLabel(definitions, 'missing')).toBe('Missing reusable component')
  })
})
