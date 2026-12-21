import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import './BuilderCanvasNode.css'

const containers = new Set(['container', 'card', 'list', 'navbar', 'tabs', 'dialog', 'form', 'scroll'])

type BuilderNode = NovaBuilderNode

type CanvasNodeProps = {
  node: BuilderNode
  nodes: BuilderNode[]
  selected: string
  activeBreakpointId?: string
  activeBreakpointLabel?: string
  definitions?: NovaBuilderDefinition[]
  assetPreviews?: Record<string, string>
  onSelect: (id: string) => void
  onMove: (id: string, parentId: string | null) => void
  onAdd: (type: string, parentId: string | null) => void
  onResize: (id: string, width: number, height: number) => void
}

function sortNodes(nodes: BuilderNode[]): BuilderNode[] {
  return [...nodes].sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
}

function previewImageSource(node: BuilderNode, assetPreviews?: Record<string, string>): string | null {
  const source = String(node.props.src || node.props.assetPath || '')
  if (!source) return null
  if (/^(?:data:|https?:|blob:)/i.test(source)) return source
  return assetPreviews?.[source] || null
}

function DefinitionPreview({ definition, breakpointId }: { definition: NovaBuilderDefinition; breakpointId?: string }) {
  const childrenOf = (parentId: string | null) => sortNodes(definition.components.filter(node => (node.parentId || null) === parentId))
  const renderNode = (node: BuilderNode, depth: number): ReactNode => {
    const override = breakpointId ? node.responsive?.[breakpointId] : undefined
    const hidden = override?.hidden === true
    const width = override?.width ?? (Number(node.props.width) || undefined)
    return <div key={node.id} className={`canvas-def-node ${hidden ? 'canvas-def-hidden' : ''}`} style={{
      marginLeft: depth ? 10 : 0,
      width: width ? Math.min(260, width) : undefined,
      background: String(node.props.background || 'transparent'),
      color: String(node.props.color || 'inherit'),
      borderRadius: Number(node.props.radius) || 4,
      padding: Math.min(10, Math.max(3, Number(node.props.padding) || 4)),
    }}>
      <span className="canvas-def-type">{node.type}</span>
      <span className="canvas-def-label">{String(node.props.label || node.props.text || node.props.placeholder || node.type)}</span>
      {hidden && <small>hidden</small>}
      {childrenOf(node.id).map(child => renderNode(child, depth + 1))}
    </div>
  }
  return <div className="canvas-component-preview">{childrenOf(null).map(node => renderNode(node, 0))}</div>
}

export function BuilderCanvasNode({ node, nodes, selected, activeBreakpointId, activeBreakpointLabel, definitions, assetPreviews, onSelect, onMove, onAdd, onResize }: CanvasNodeProps) {
  const children = sortNodes(nodes.filter(item => item.parentId === node.id))
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const origin = useRef<{ x: number; y: number; width: number; height: number; pointerId: number } | null>(null)
  const override = activeBreakpointId ? node.responsive?.[activeBreakpointId] : undefined
  const hidden = override?.hidden === true
  const baseWidth = (Number(node.props.width) || 'auto') as number | 'auto'
  const baseHeight = (Number(node.props.height) || 'auto') as number | 'auto'
  const effectiveWidth = override?.width ?? baseWidth
  const effectiveHeight = override?.height ?? baseHeight
  const isInstance = node.type === 'component'
  const definition = isInstance ? definitions?.find(item => item.id === String(node.props.definitionId || '')) : undefined
  const previewSource = node.type === 'image' ? previewImageSource(node, assetPreviews) : null
  const resizeStart = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const box = event.currentTarget.parentElement!.getBoundingClientRect()
    origin.current = {
      x: event.clientX,
      y: event.clientY,
      width: typeof effectiveWidth === 'number' ? effectiveWidth : box.width,
      height: typeof effectiveHeight === 'number' ? effectiveHeight : Math.max(box.height, 48),
      pointerId: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setSize({ width: origin.current.width, height: origin.current.height })
  }
  const resizeMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!origin.current || origin.current.pointerId !== event.pointerId) return
    setSize({
      width: Math.max(48, Math.round(origin.current.width + event.clientX - origin.current.x)),
      height: Math.max(40, Math.round(origin.current.height + event.clientY - origin.current.y)),
    })
  }
  const resizeEnd = (event: PointerEvent<HTMLButtonElement>) => {
    if (!origin.current || origin.current.pointerId !== event.pointerId) return
    const final = size || { width: origin.current.width, height: origin.current.height }
    onResize(node.id, final.width, final.height)
    origin.current = null
    setSize(null)
  }
  const renderChildren = (): ReactNode => children.map(child => <BuilderCanvasNode
    key={child.id}
    node={child}
    nodes={nodes}
    selected={selected}
    activeBreakpointId={activeBreakpointId}
    activeBreakpointLabel={activeBreakpointLabel}
    definitions={definitions}
    assetPreviews={assetPreviews}
    onSelect={onSelect}
    onMove={onMove}
    onAdd={onAdd}
    onResize={onResize}
  />)
  return <article
    draggable
    onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData('application/nova-node', node.id) }}
    onDragOver={event => { if (containers.has(node.type)) event.preventDefault() }}
    onDrop={event => {
      if (!containers.has(node.type)) return
      event.preventDefault()
      event.stopPropagation()
      const type = event.dataTransfer.getData('application/nova-component')
      const id = event.dataTransfer.getData('application/nova-node')
      if (type) onAdd(type, node.id)
      else if (id) onMove(id, node.id)
    }}
    className={`canvas-node ${selected === node.id ? 'selected' : ''} ${containers.has(node.type) ? 'canvas-node-group' : ''} ${hidden ? 'canvas-node-hidden' : ''} ${isInstance ? 'canvas-node-instance' : ''}`}
    style={{
      background: String(node.props.background || 'transparent'),
      color: String(node.props.color || '#252632'),
      borderRadius: Number(node.props.radius) || 0,
      padding: Number(node.props.padding) || 8,
      margin: Number(node.props.margin) || 8,
      fontSize: Number(node.props.fontSize) || 15,
      width: size?.width ?? effectiveWidth,
      height: size?.height ?? effectiveHeight,
      textAlign: (node.props.align as 'left' | 'center' | 'right') || 'left',
    }}
    onClick={event => { event.stopPropagation(); onSelect(node.id) }}
  >
    <span className="node-type">{isInstance ? 'component' : node.type}</span>
    {isInstance && <span className="node-component-name">{definition?.name || 'Missing reusable component'}</span>}
    {!isInstance && <span className="canvas-node-label">{String(node.props.label || node.props.text || node.props.placeholder || node.type)}</span>}
    {hidden && <span className="node-breakpoint-badge">Hidden at {activeBreakpointLabel || activeBreakpointId}</span>}
    {node.type === 'image' && previewSource && <img className="canvas-node-image" src={previewSource} alt={String(node.props.alt || node.props.label || 'Bound project asset')} draggable={false} />}
    {node.type === 'image' && !previewSource && <span className="canvas-node-label">{String(node.props.assetPath || node.props.src || 'No image asset bound')}</span>}
    {isInstance && <DefinitionPreview definition={definition || { id: '', projectId: '', name: '', description: '', components: [], createdAt: '', updatedAt: '' }} breakpointId={activeBreakpointId} />}
    {!isInstance && children.length > 0 && <div className="canvas-node-children">{renderChildren()}</div>}
    {containers.has(node.type) && children.length === 0 && <span className="canvas-drop-hint">Drop a component inside</span>}
    {!isInstance && <button className="canvas-resize-handle" title="Resize component" aria-label={`Resize ${node.type}`} onPointerDown={resizeStart} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd} />}
  </article>
}
