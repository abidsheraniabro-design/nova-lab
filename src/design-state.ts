export type DesignScreen = NovaBuilderScreen
export type DesignNode = NovaBuilderNode

export type DesignAction =
  | { type: 'add'; component: DesignNode; parentId?: string | null }
  | { type: 'update'; id: string; props: Record<string, unknown> }
  | { type: 'responsive'; id: string; breakpointId: string; override: NovaBuilderResponsive | null }
  | { type: 'delete'; id: string }
  | { type: 'move'; id: string; parentId: string | null; position: number }
  | { type: 'duplicate'; id: string; newId: () => string }
  | { type: 'replace'; state: DesignScreen }

const containers = new Set(['container', 'card', 'list', 'navbar', 'tabs', 'dialog', 'form', 'scroll'])

function cloneResponsive(responsive?: Record<string, NovaBuilderResponsive>): Record<string, NovaBuilderResponsive> | undefined {
  if (!responsive) return undefined
  return Object.fromEntries(Object.entries(responsive).map(([key, value]) => [key, { ...value }]))
}

function reindex(nodes: DesignNode[]): DesignNode[] {
  const normalized = nodes.map(node => ({ ...node, props: { ...node.props } }))
  const groups = new Map<string, DesignNode[]>()
  for (const node of normalized) {
    const key = node.parentId || ''
    groups.set(key, [...(groups.get(key) || []), node])
  }
  for (const group of groups.values()) group.forEach((node, index) => { node.position = index })
  return normalized
}

export function reduceDesign(state: DesignScreen, action: DesignAction): DesignScreen {
  const nodes = state.components
  if (action.type === 'replace') return action.state
  if (action.type === 'add') {
    const parentId = action.parentId || null
    const parent = parentId ? nodes.find(node => node.id === parentId) : undefined
    if (parentId && (!parent || !containers.has(parent.type))) return state
    return { ...state, components: reindex([...nodes, { ...action.component, parentId, props: { ...action.component.props }, responsive: cloneResponsive(action.component.responsive) }]) }
  }
  if (action.type === 'update') return { ...state, components: nodes.map(node => node.id === action.id ? { ...node, props: { ...node.props, ...action.props } } : node) }
  if (action.type === 'responsive') return { ...state, components: nodes.map(node => {
    if (node.id !== action.id) return node
    const responsive = { ...(node.responsive || {}) }
    if (!action.override || Object.keys(action.override).length === 0) delete responsive[action.breakpointId]
    else responsive[action.breakpointId] = { ...action.override }
    return { ...node, responsive }
  }) }
  if (action.type === 'delete') {
    const removed = new Set([action.id])
    for (let changed = true; changed;) {
      changed = false
      for (const node of nodes) if (node.parentId && removed.has(node.parentId) && !removed.has(node.id)) { removed.add(node.id); changed = true }
    }
    return { ...state, components: reindex(nodes.filter(node => !removed.has(node.id))) }
  }
  if (action.type === 'move') {
    const moving = nodes.find(node => node.id === action.id)
    const parentId = action.parentId || null
    const parent = parentId ? nodes.find(node => node.id === parentId) : undefined
    if (!moving || (parentId && (!parent || !containers.has(parent.type)))) return state
    for (let ancestor = parent; ancestor; ancestor = ancestor.parentId ? nodes.find(node => node.id === ancestor.parentId) : undefined) if (ancestor.id === moving.id) return state
    const next = nodes.filter(node => node.id !== action.id)
    const siblings = next.filter(node => (node.parentId || null) === parentId).sort((a, b) => a.position - b.position)
    const at = Math.max(0, Math.min(siblings.length, Math.trunc(action.position)))
    siblings.splice(at, 0, { ...moving, parentId })
    const groupIds = new Set(siblings.map(node => node.id))
    const updated = [...next.filter(node => !groupIds.has(node.id)), ...siblings]
    return { ...state, components: reindex(updated) }
  }
  const root = nodes.find(node => node.id === action.id)
  if (!root) return state
  const subtree = new Set([root.id])
  for (let changed = true; changed;) {
    changed = false
    for (const node of nodes) if (node.parentId && subtree.has(node.parentId) && !subtree.has(node.id)) { subtree.add(node.id); changed = true }
  }
  const idMap = new Map([...subtree].map(id => [id, action.newId()]))
  const clones = nodes.filter(node => subtree.has(node.id)).map(node => ({
    ...node,
    id: idMap.get(node.id)!,
    parentId: node.id === root.id ? root.parentId : idMap.get(node.parentId!)!,
    props: { ...node.props },
    responsive: cloneResponsive(node.responsive),
    position: node.id === root.id ? nodes.filter(item => item.parentId === root.parentId).length : node.position,
  }))
  return { ...state, components: [...nodes, ...clones] }
}
