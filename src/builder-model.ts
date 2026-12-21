export const DEFAULT_BUILDER_BREAKPOINTS: NovaBuilderBreakpoint[] = [
  { id: 'mobile', name: 'Mobile', width: 390 },
  { id: 'tablet', name: 'Tablet', width: 768 },
  { id: 'desktop', name: 'Desktop', width: 1024 },
]

function sortByPosition(nodes: NovaBuilderNode[]): NovaBuilderNode[] {
  return [...nodes].sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
}

export function definitionComponents(definitions: NovaBuilderDefinition[], id: string): NovaBuilderNode[] | null {
  const definition = definitions.find(item => item.id === id)
  return definition ? definition.components : null
}

/**
 * Flatten a selected screen subtree into a primitive-only reusable component
 * tree. Nested reusable instances are expanded with instance-prefixed ids so
 * the new definition stays self-contained and has no cycles.
 */
export function flattenSubtreeForDefinition(
  components: NovaBuilderNode[],
  rootId: string,
  definitions: NovaBuilderDefinition[],
): NovaBuilderNode[] {
  const root = components.find(node => node.id === rootId)
  if (!root) throw new Error('Select a component first.')
  const definitionMap = new Map(definitions.map(item => [item.id, item.components]))
  const byParent = new Map<string, NovaBuilderNode[]>()
  for (const node of components) {
    const key = node.parentId || ''
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(node)
  }
  for (const [key, list] of byParent) byParent.set(key, sortByPosition(list))

  const output: NovaBuilderNode[] = []
  const positions = new Map<string, number>()
  const usedIds = new Set<string>()
  const copyResponsive = (responsive?: Record<string, NovaBuilderResponsive>) => responsive
    ? Object.fromEntries(Object.entries(responsive).map(([key, value]) => [key, { ...value }]))
    : {}
  const push = (node: NovaBuilderNode, parentId: string | null, id: string) => {
    if (usedIds.has(id)) throw new Error('Duplicate component id while creating the reusable component.')
    usedIds.add(id)
    const key = parentId || ''
    const position = positions.get(key) || 0
    positions.set(key, position + 1)
    output.push({ id, type: node.type, parentId, position, props: { ...node.props }, responsive: copyResponsive(node.responsive) })
  }

  function emitDefinitionTree(tree: NovaBuilderNode[], prefix: string, rootParentId: string | null, depth: number) {
    if (depth > 8) throw new Error('Reusable component nesting is too deep.')
    const grouped = new Map<string, NovaBuilderNode[]>()
    for (const node of tree) {
      const key = node.parentId || ''
      if (!grouped.has(key)) grouped.set(key, [])
      grouped.get(key)!.push(node)
    }
    for (const [key, list] of grouped) grouped.set(key, sortByPosition(list))
    const emit = (parentKey: string | null, mappedParentId: string | null, level: number) => {
      if (level > 16) return
      for (const node of grouped.get(parentKey || '') || []) {
        const id = `${prefix}${node.id}`
        if (id.length > 100) throw new Error('Reusable component ids are too long to combine.')
        if (node.type === 'component') continue
        push(node, mappedParentId, id)
        emit(node.id, id, level + 1)
      }
    }
    emit(null, rootParentId, 1)
  }

  function emit(node: NovaBuilderNode, parentId: string | null, prefix: string, depth: number) {
    if (depth > 32) throw new Error('Component nesting is too deep.')
    if (node.type === 'component') {
      const definitionId = String(node.props.definitionId || '')
      const tree = definitionMap.get(definitionId)
      if (!tree || !tree.length) throw new Error('The selection contains a missing reusable component.')
      emitDefinitionTree(tree, `${prefix}${node.id}~`, parentId, depth + 1)
      return
    }
    push(node, parentId, `${prefix}${node.id}`)
    for (const child of byParent.get(node.id) || []) emit(child, node.id, prefix, depth + 1)
  }

  emit(root, null, '', 0)
  return output
}

export function flattenAllInstances(components: NovaBuilderNode[], definitions: NovaBuilderDefinition[]): NovaBuilderNode[] {
  const result: NovaBuilderNode[] = []
  for (const root of sortByPosition(components.filter(node => !node.parentId))) {
    result.push(...flattenSubtreeForDefinition(components, root.id, definitions))
  }
  return result
}

export function responsiveOverride(node: NovaBuilderNode, breakpointId: string): NovaBuilderResponsive | undefined {
  return node.responsive?.[breakpointId]
}

export function definitionPreviewLabel(definitions: NovaBuilderDefinition[], definitionId: string): string {
  return definitions.find(item => item.id === definitionId)?.name || 'Missing reusable component'
}

export function countNodes(components: NovaBuilderNode[]): number {
  return components.length
}
