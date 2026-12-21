import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Code2,
  Copy,
  Layers,
  LoaderCircle,
  Monitor,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react'
import { BuilderCanvasNode } from './BuilderCanvasNode'
import { DEFAULT_BUILDER_BREAKPOINTS, definitionPreviewLabel, flattenSubtreeForDefinition } from './builder-model'
import { createBuilderSaveQueue } from './builder-save-queue'
import { reduceDesign, type DesignAction } from './design-state'

type Screen = NovaBuilderScreen
type Node = NovaBuilderNode
type SaveOverrides = { framework?: string; activeScreenId?: string | null; breakpoints?: NovaBuilderBreakpoint[] }

const library = ['text', 'button', 'input', 'image', 'card', 'list', 'navbar', 'tabs', 'dialog', 'form', 'table', 'icon', 'container', 'scroll']
const containerTypes = new Set(['container', 'card', 'list', 'navbar', 'tabs', 'dialog', 'form', 'scroll'])
const propDefaults: Record<string, Record<string, unknown>> = {
  text: { text: 'Text label', color: '#272a32', fontSize: 18 },
  button: { label: 'Continue', background: '#7158ee', color: '#ffffff', radius: 12, padding: 14 },
  input: { placeholder: 'Enter a value', background: '#ffffff', radius: 10, padding: 12 },
  image: { label: 'Image placeholder', background: '#e8e9f1' },
  card: { background: '#ffffff', radius: 16, padding: 18 },
  list: { text: 'List item', background: '#ffffff', padding: 12 },
  navbar: { text: 'Home   Explore   Profile', background: '#ffffff', padding: 14 },
  tabs: { text: 'Overview   Details   Activity', background: '#f4f4f8', padding: 12 },
  dialog: { text: 'Dialog message', background: '#ffffff', radius: 14, padding: 18 },
  form: { text: 'Form group', background: '#f8f8fb', padding: 16 },
  table: { text: 'Name     Status     Date', background: '#ffffff', padding: 12 },
  icon: { text: '✦', color: '#7158ee', fontSize: 22 },
  container: { background: '#f3f4f8', padding: 16 },
  scroll: { text: 'Scrollable content', background: '#ffffff', padding: 12 },
}

function makeId() {
  return crypto.randomUUID()
}

function BreakpointIcon({ id }: { id: string }) {
  if (id === 'tablet') return <Tablet size={12} />
  if (id === 'desktop') return <Monitor size={12} />
  return <Smartphone size={12} />
}

function BreakpointWidthInput({ breakpoint, onChange }: { breakpoint: NovaBuilderBreakpoint; onChange: (width: number) => void }) {
  const [draft, setDraft] = useState(String(breakpoint.width))
  const [lastWidth, setLastWidth] = useState(breakpoint.width)
  if (lastWidth !== breakpoint.width) {
    setLastWidth(breakpoint.width)
    setDraft(String(breakpoint.width))
  }
  const commit = () => {
    const value = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(value)) onChange(value)
    setDraft(String(breakpoint.width))
  }
  return <input
    type="number"
    min={240}
    max={1600}
    value={draft}
    aria-label={`${breakpoint.name} width`}
    title="Canvas width for this breakpoint"
    onChange={event => setDraft(event.target.value)}
    onBlur={commit}
    onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') { setDraft(String(breakpoint.width)); event.currentTarget.blur() }
    }}
  />
}

function ResponsiveNumberInput({ value, placeholder, label, min, max, onChange }: {
  value: number | undefined
  placeholder: string
  label: string
  min: number
  max: number
  onChange: (value: number | undefined) => void
}) {
  const text = value === undefined ? '' : String(value)
  const [draft, setDraft] = useState(text)
  const [lastValue, setLastValue] = useState(value)
  if (lastValue !== value) {
    setLastValue(value)
    setDraft(text)
  }
  const commit = () => {
    const trimmed = draft.trim()
    if (trimmed === '') onChange(undefined)
    else if (Number.isFinite(Number(trimmed))) onChange(Number(trimmed))
    setDraft(text)
  }
  return <input
    type="number"
    min={min}
    max={max}
    placeholder={placeholder}
    aria-label={label}
    value={draft}
    onChange={event => setDraft(event.target.value)}
    onBlur={commit}
    onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') { setDraft(text); event.currentTarget.blur() }
    }}
  />
}

function imagePreviewSource(node: Node, previews: Record<string, string>): string | null {
  const source = String(node.props.src || node.props.assetPath || '')
  if (!source) return null
  if (/^(?:data:|https?:|blob:)/i.test(source)) return source
  return previews[source] || null
}

export function VisualBuilder({ project, notify }: { project: NovaProject; notify: (message: string) => void }) {
  const [screens, setScreens] = useState<Screen[]>([])
  const [framework, setFramework] = useState('react')
  const [screenId, setScreenId] = useState('')
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [breakpoints, setBreakpoints] = useState<NovaBuilderBreakpoint[]>(DEFAULT_BUILDER_BREAKPOINTS)
  const [activeBreakpointId, setActiveBreakpointId] = useState(DEFAULT_BUILDER_BREAKPOINTS[0].id)
  const [definitions, setDefinitions] = useState<NovaBuilderDefinition[]>([])
  const [definitionName, setDefinitionName] = useState('')
  const [assets, setAssets] = useState<NovaBuilderAsset[]>([])
  const [assetPreviews, setAssetPreviews] = useState<Record<string, string>>({})
  const [source, setSource] = useState('')
  const [exportPath, setExportPath] = useState('src/screens/GeneratedScreen.tsx')
  const [working, setWorking] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const history = useRef<{ past: Screen[][]; future: Screen[][] }>({ past: [], future: [] })
  const [saveQueue] = useState(() => createBuilderSaveQueue(payload => window.nova.phase4.builder.save(payload), {
    delay: 250,
    onError: error => notify(String(error)),
  }))
  const previewRequests = useRef<Set<string>>(new Set())
  const previewGeneration = useRef(0)

  const current = screens.find(screen => screen.id === screenId) || screens[0] || null
  const selectedNode = current?.components.find(node => node.id === selected) || null
  const activeBreakpoint = breakpoints.find(item => item.id === activeBreakpointId) || breakpoints[0] || DEFAULT_BUILDER_BREAKPOINTS[0]

  useEffect(() => {
    let active = true
    previewGeneration.current += 1
    previewRequests.current.clear()
    void Promise.all([
      window.nova.phase4.builder.get(project.id),
      window.nova.phase4.builder.definitions(project.id),
      window.nova.phase4.builder.assets(project.id),
    ]).then(([state, definitionList, assetList]) => {
      if (!active) return
      const nextBreakpoints = state.breakpoints?.length ? state.breakpoints : DEFAULT_BUILDER_BREAKPOINTS
      setFramework(state.framework)
      setBreakpoints(nextBreakpoints)
      setActiveBreakpointId(previousId => nextBreakpoints.some(item => item.id === previousId) ? previousId : nextBreakpoints[0].id)
      let nextScreens = state.screens
      if (!nextScreens.length) {
        const first: Screen = { id: makeId(), name: 'Home', width: nextBreakpoints[0].width || 390, height: 844, background: '#ffffff', components: [] }
        nextScreens = [first]
        void window.nova.phase4.builder.save({ projectId: project.id, framework: state.framework, activeScreenId: first.id, screens: nextScreens, breakpoints: nextBreakpoints }).catch(error => notify(String(error)))
      }
      setScreens(nextScreens)
      setScreenId(state.activeScreenId && nextScreens.some(item => item.id === state.activeScreenId) ? state.activeScreenId : nextScreens[0].id)
      setDefinitions(definitionList)
      setAssets(assetList)
      setAssetPreviews({})
      setLoading(false)
    }).catch(error => {
      if (!active) return
      notify(String(error))
      setLoading(false)
    })
    return () => { active = false }
  }, [project.id, notify])

  // Flush any debounced save when the builder closes or the project changes.
  useEffect(() => {
    return () => { void saveQueue.flush() }
  }, [project.id, saveQueue])

  useEffect(() => {
    const flush = () => { void saveQueue.flush() }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [saveQueue])

  useEffect(() => {
    if (!current) return
    const generation = previewGeneration.current
    const sources = new Set<string>()
    const collect = (nodes: Node[]) => {
      for (const node of nodes) {
        if (node.type !== 'image') continue
        const value = String(node.props.src || node.props.assetPath || '')
        if (value && !/^(?:data:|https?:|blob:)/i.test(value)) sources.add(value)
      }
    }
    collect(current.components)
    for (const definition of definitions) collect(definition.components)
    const pending = [...sources].filter(value => !assetPreviews[value] && !previewRequests.current.has(value)).slice(0, 12)
    if (!pending.length) return
    for (const value of pending) previewRequests.current.add(value)
    for (const value of pending) {
      void window.nova.phase4.builder.assetPreview({ projectId: project.id, path: value }).then(dataUrl => {
        if (previewGeneration.current !== generation) return
        setAssetPreviews(existing => existing[value] ? existing : { ...existing, [value]: dataUrl })
      }).catch(() => {
        // Values that are not project image files (for example bundler aliases) simply have no thumbnail.
      })
    }
  }, [project.id, current, definitions, assetPreviews])

  function payloadFor(nextScreens: Screen[], overrides: SaveOverrides = {}) {
    return {
      projectId: project.id,
      framework: overrides.framework ?? framework,
      activeScreenId: overrides.activeScreenId === undefined ? screenId : overrides.activeScreenId,
      screens: nextScreens,
      breakpoints: overrides.breakpoints ?? breakpoints,
    }
  }

  function scheduleSave(nextScreens: Screen[], overrides: SaveOverrides = {}) {
    saveQueue.schedule(payloadFor(nextScreens, overrides))
  }

  function saveNow(nextScreens: Screen[], overrides: SaveOverrides = {}) {
    void saveQueue.flush(payloadFor(nextScreens, overrides))
  }

  function commitScreens(next: Screen[], options: { record?: boolean } & SaveOverrides = {}) {
    const { record = true, ...overrides } = options
    if (record) {
      history.current = { past: [...history.current.past, screens].slice(-40), future: [] }
      setCanUndo(true)
      setCanRedo(false)
    }
    setScreens(next)
    scheduleSave(next, overrides)
  }

  function dispatch(action: DesignAction) {
    if (!current) return
    const next = reduceDesign(current, action)
    commitScreens(screens.map(screen => screen.id === current.id ? next : screen))
  }

  function addComponent(type: string, parentId: string | null = null) {
    if (!current) return
    const position = current.components.filter(node => node.parentId === parentId).length
    const node: Node = { id: makeId(), type, parentId, position, props: { ...propDefaults[type] }, responsive: {} }
    dispatch({ type: 'add', component: node, parentId })
    setSelected(node.id)
  }

  function moveComponent(id: string, parentId: string | null) {
    if (!current) return
    const position = current.components.filter(node => node.parentId === parentId && node.id !== id).length
    dispatch({ type: 'move', id, parentId, position })
  }

  function resizeNode(id: string, width: number, height: number) {
    if (!current) return
    const node = current.components.find(item => item.id === id)
    const existing = node?.responsive?.[activeBreakpoint.id] || {}
    dispatch({ type: 'responsive', id, breakpointId: activeBreakpoint.id, override: { ...existing, width, height } })
  }

  function updateResponsive(id: string, breakpointId: string, patch: NovaBuilderResponsive) {
    const node = current?.components.find(item => item.id === id)
    const next: NovaBuilderResponsive = { ...(node?.responsive?.[breakpointId] || {}), ...patch }
    if (next.width === undefined || next.width === null || Number.isNaN(Number(next.width))) delete next.width
    else next.width = Math.max(24, Math.min(4000, Math.round(Number(next.width))))
    if (next.height === undefined || next.height === null || Number.isNaN(Number(next.height))) delete next.height
    else next.height = Math.max(24, Math.min(8000, Math.round(Number(next.height))))
    if (next.hidden === false || patch.hidden === false) delete next.hidden
    if (patch.hidden === true) next.hidden = true
    dispatch({ type: 'responsive', id, breakpointId, override: Object.keys(next).length ? next : null })
  }

  function updateBreakpointWidth(id: string, value: number) {
    if (!Number.isFinite(value)) return
    const width = Math.round(value)
    if (width < 240 || width > 1600) return
    if (breakpoints.some(item => item.id !== id && item.width === width)) return
    const next = breakpoints.map(item => item.id === id ? { ...item, width } : item)
    setBreakpoints(next)
    scheduleSave(screens, { breakpoints: next })
  }

  function selectScreen(id: string) {
    setScreenId(id)
    setSelected('')
    saveNow(screens, { activeScreenId: id })
  }

  function addScreen() {
    const next: Screen = { id: makeId(), name: `Screen ${screens.length + 1}`, width: activeBreakpoint.width || 390, height: 844, background: '#ffffff', components: [] }
    commitScreens([...screens, next], { activeScreenId: next.id })
    setScreenId(next.id)
    setSelected('')
  }

  function setFrameworkValue(value: string) {
    setFramework(value)
    saveNow(screens, { framework: value })
  }

  function restoreFromHistory(next: Screen[]) {
    const nextScreenId = next.some(screen => screen.id === screenId) ? screenId : next[0]?.id || ''
    const nextScreen = next.find(screen => screen.id === nextScreenId)
    if (!nextScreen?.components.some(node => node.id === selected)) setSelected('')
    setScreenId(nextScreenId)
    setScreens(next)
    saveNow(next, { activeScreenId: nextScreenId })
  }

  function undo() {
    const previous = history.current.past.pop()
    if (!previous) return
    history.current.future = [screens, ...history.current.future].slice(0, 40)
    setCanUndo(history.current.past.length > 0)
    setCanRedo(true)
    restoreFromHistory(previous)
  }

  function redo() {
    const next = history.current.future.shift()
    if (!next) return
    history.current.past = [...history.current.past, screens].slice(-40)
    setCanUndo(true)
    setCanRedo(history.current.future.length > 0)
    restoreFromHistory(next)
  }

  async function persistDefinition(sourceDefinition?: NovaBuilderDefinition) {
    if (!current) return
    if (!selected) {
      notify('Select a component layer to reuse first.')
      return
    }
    const name = (sourceDefinition?.name || definitionName).trim()
    if (!name) {
      notify('Enter a name for the reusable component.')
      return
    }
    try {
      const components = flattenSubtreeForDefinition(current.components, selected, definitions)
      const saved = await window.nova.phase4.builder.saveDefinition({ projectId: project.id, id: sourceDefinition?.id, name, components })
      setDefinitions(await window.nova.phase4.builder.definitions(project.id))
      setDefinitionName('')
      notify(sourceDefinition
        ? `Reusable component “${saved.name}” updated. All instances now use the selected subtree.`
        : `Reusable component “${saved.name}” saved. Insert it from the Reusable panel.`)
    } catch (error) {
      notify(String(error))
    }
  }

  function insertDefinition(definition: NovaBuilderDefinition) {
    if (!current) return
    const parentId = selectedNode && containerTypes.has(selectedNode.type) ? selectedNode.id : null
    const position = current.components.filter(node => node.parentId === parentId).length
    const node: Node = { id: makeId(), type: 'component', parentId, position, props: { definitionId: definition.id }, responsive: {} }
    dispatch({ type: 'add', component: node, parentId })
    setSelected(node.id)
  }

  async function deleteDefinition(definition: NovaBuilderDefinition) {
    try {
      await window.nova.phase4.builder.deleteDefinition(project.id, definition.id)
      setDefinitions(await window.nova.phase4.builder.definitions(project.id))
      notify(`Deleted reusable component “${definition.name}”. Existing instances remain as missing placeholders until removed.`)
    } catch (error) {
      notify(String(error))
    }
  }

  function resetAssetPreviews() {
    previewGeneration.current += 1
    previewRequests.current.clear()
    setAssetPreviews({})
  }

  async function refreshAssets() {
    try {
      const list = await window.nova.phase4.builder.assets(project.id)
      setAssets(list)
      resetAssetPreviews()
    } catch (error) {
      notify(String(error))
    }
  }

  async function importAsset() {
    try {
      const imported = await window.nova.phase4.builder.importAsset(project.id)
      if (!imported) return
      const list = await window.nova.phase4.builder.assets(project.id)
      setAssets(list)
      resetAssetPreviews()
      if (selectedNode?.type === 'image') dispatch({ type: 'update', id: selectedNode.id, props: { assetPath: imported.path, src: imported.path } })
      notify(`Imported ${imported.path}.`)
    } catch (error) {
      notify(String(error))
    }
  }

  function bindAsset(value: string) {
    if (!selectedNode || selectedNode.type !== 'image') return
    dispatch({ type: 'update', id: selectedNode.id, props: { assetPath: value, src: value } })
  }

  async function generateSource() {
    if (!screens.length) return
    setWorking(true)
    try {
      const code = await window.nova.phase4.builder.generateApp({ projectId: project.id, screens, framework, breakpoints, definitions })
      setSource(code)
      setExportPath('src/App.tsx')
    } catch (error) {
      notify(String(error))
    } finally {
      setWorking(false)
    }
  }

  async function generateCurrentScreenSource() {
    if (!current) return
    setWorking(true)
    try {
      const navigation = Object.fromEntries(screens.map((screen, index) => [screen.id, index]))
      const code = await window.nova.phase4.builder.generate({ projectId: project.id, screen: current, components: current.components, framework, breakpoints, definitions, navigation })
      setSource(code)
      setExportPath(`src/screens/${current.name.replace(/[^a-zA-Z0-9_$]/g, '') || 'GeneratedScreen'}.tsx`)
    } catch (error) {
      notify(String(error))
    } finally {
      setWorking(false)
    }
  }

  async function exportSource() {
    if (!source) return
    setWorking(true)
    try {
      const ok = await window.nova.phase4.builder.export({ projectId: project.id, path: exportPath, content: source })
      if (ok) notify(`Generated UI source saved to ${exportPath}.`)
    } catch (error) {
      notify(String(error))
    } finally {
      setWorking(false)
    }
  }

  function renderLayerTree(parentId: string | null = null, depth = 0): ReactNode {
    if (!current) return null
    return current.components.filter(node => node.parentId === parentId).sort((a, b) => a.position - b.position).map(node => {
      const definition = node.type === 'component' ? definitions.find(item => item.id === String(node.props.definitionId || '')) : undefined
      const label = node.type === 'component' ? `Reusable · ${definition?.name || 'Missing'}` : String(node.props.label || node.props.text || node.props.placeholder || node.id.slice(0, 6))
      return <div className="builder-layer-group" key={node.id}>
        <button type="button" className={`layer-row ${selected === node.id ? 'selected' : ''}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => setSelected(node.id)}>
          <span>{node.type}</span><small>{label}</small>
        </button>
        {renderLayerTree(node.id, depth + 1)}
      </div>
    })
  }

  if (loading) return <div className="p4-empty">Loading project design…</div>

  const sortedBreakpoints = [...breakpoints].sort((left, right) => left.width - right.width)
  const breakpointRanges = sortedBreakpoints.map((breakpoint, index) => {
    if (sortedBreakpoints.length === 1) return `${breakpoint.name}: all widths`
    if (index === 0) return `${breakpoint.name}: below ${sortedBreakpoints[1].width}px`
    if (index === sortedBreakpoints.length - 1) return `${breakpoint.name}: ${breakpoint.width}px and wider`
    return `${breakpoint.name}: ${breakpoint.width}–${sortedBreakpoints[index + 1].width - 1}px`
  }).join(' · ')
  const boundAsset = selectedNode?.type === 'image'
    ? (assets.some(asset => asset.path === String(selectedNode.props.assetPath || '')) ? String(selectedNode.props.assetPath) : assets.some(asset => asset.path === String(selectedNode.props.src || '')) ? String(selectedNode.props.src) : '')
    : ''
  const selectedPreview = selectedNode?.type === 'image' ? imagePreviewSource(selectedNode, assetPreviews) : null

  return <div className="visual-builder">
    <aside className="builder-library">
      <div className="p4-panel-title"><Layers size={15} /> COMPONENTS</div>
      {library.map(type => <button type="button" className="library-item" draggable key={type} onDragStart={event => event.dataTransfer.setData('application/nova-component', type)} onClick={() => addComponent(type)}><Plus size={13} />{type}</button>)}
      <div className="p4-panel-title builder-section-title"><Blocks size={14} /> REUSABLE</div>
      {!definitions.length && <small className="asset-meta">Select a layer and save it as a reusable component.</small>}
      {definitions.map(definition => <div className="builder-definition" key={definition.id}>
        <b title={definition.name}>{definition.name}</b>
        <small>{definition.components.length} nodes</small>
        <div className="builder-definition-actions">
          <button type="button" onClick={() => insertDefinition(definition)}><Plus size={11} /> Insert</button>
          <button type="button" disabled={!selected} title="Replace this definition with the selected component subtree" onClick={() => void persistDefinition(definition)}><Save size={11} /> Update</button>
          <button type="button" className="danger" onClick={() => void deleteDefinition(definition)}><Trash2 size={11} /> Delete</button>
        </div>
      </div>)}
      <div className="builder-definition-form">
        <input value={definitionName} maxLength={80} onChange={event => setDefinitionName(event.target.value)} placeholder="Reusable component name" />
        <button type="button" className="primary-btn" disabled={!selected || !definitionName.trim()} onClick={() => void persistDefinition()}><Plus size={12} /> Save selection</button>
      </div>
      <small className="asset-meta">The selected layer and its children become one reusable definition. Instances update when the definition is updated.</small>
    </aside>
    <section className="builder-center">
      <div className="builder-toolbar">
        <label>Framework<select value={framework} onChange={event => setFrameworkValue(event.target.value)}><option value="react">React</option><option value="react-native">React Native / Expo</option></select></label>
        <label>Screen<select value={current?.id || ''} onChange={event => selectScreen(event.target.value)}>{screens.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button type="button" title="Add screen" onClick={addScreen}><Plus size={14} /></button>
        <button type="button" title="Undo" onClick={undo} disabled={!canUndo}><Undo2 size={14} /></button>
        <button type="button" title="Redo" onClick={redo} disabled={!canRedo}><Redo2 size={14} /></button>
        <div className="breakpoint-group">
          {breakpoints.map(breakpoint => <button type="button" key={breakpoint.id} className={breakpoint.id === activeBreakpointId ? 'active' : ''} title={`${breakpoint.name} breakpoint · ${breakpoint.width}px`} onClick={() => setActiveBreakpointId(breakpoint.id)}><BreakpointIcon id={breakpoint.id} />{breakpoint.name}</button>)}
          <BreakpointWidthInput breakpoint={activeBreakpoint} onChange={width => updateBreakpointWidth(activeBreakpoint.id, width)} />
        </div>
        <button type="button" className="secondary-btn" disabled={working} onClick={() => void generateSource()}><Code2 size={14} /> Generate app code</button>
        <button type="button" className="secondary-btn" disabled={working} onClick={() => void generateCurrentScreenSource()}><Code2 size={14} /> Current screen</button>
      </div>
      <div className="builder-canvas-wrap">
        <div
          className="builder-canvas"
          style={{
            width: activeBreakpoint.width,
            minHeight: current?.height || 844,
            background: String(current?.background || current?.components.find(node => node.type === 'container')?.props.background || '#f3f4f8'),
          }}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault()
            const type = event.dataTransfer.getData('application/nova-component')
            if (type) void addComponent(type, null)
            else {
              const id = event.dataTransfer.getData('application/nova-node')
              if (id && current) moveComponent(id, null)
            }
          }}
        >
          {current && current.components.filter(node => !node.parentId).sort((a, b) => a.position - b.position).map(node => <BuilderCanvasNode
            key={node.id}
            node={node}
            nodes={current.components}
            selected={selected}
            activeBreakpointId={activeBreakpoint.id}
            activeBreakpointLabel={activeBreakpoint.name}
            definitions={definitions}
            assetPreviews={assetPreviews}
            onSelect={setSelected}
            onMove={moveComponent}
            onAdd={(type, parentId) => void addComponent(type, parentId)}
            onResize={resizeNode}
          />)}
          {!current?.components.length && <div className="canvas-blank"><Smartphone size={23} /><b>Drop a component</b><span>Use the library on the left or prompt an agent.</span></div>}
        </div>
      </div>
      {source && <div className="source-export">
        <header><b>Generated source preview</b><input value={exportPath} onChange={event => setExportPath(event.target.value)} /><button type="button" className="primary-btn" disabled={working} onClick={() => void exportSource()}>{working ? <LoaderCircle className="spin" size={13} /> : <Save size={13} />} Approve and write file</button></header>
        <pre>{source}</pre>
      </div>}
    </section>
    <aside className="builder-inspector">
      <div className="p4-panel-title">LAYERS / PROPERTIES</div>
      {renderLayerTree()}
      {selectedNode ? <div className="node-properties">
        <h3>{selectedNode.type} properties</h3>
        {selectedNode.type === 'component' && <small className="asset-meta">Reusable instance of “{definitionPreviewLabel(definitions, String(selectedNode.props.definitionId || ''))}”. Edit its definition or remove this instance; generated source expands it into primitive components.</small>}
        {selectedNode.type === 'button' && <label>Navigate to<select value={String(selectedNode.props.navigateTo || '')} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { navigateTo: event.target.value } })}><option value="">No navigation</option>{screens.filter(screen => screen.id !== current?.id).map(screen => <option key={screen.id} value={screen.id}>{screen.name}</option>)}</select></label>}
        {selectedNode.type === 'image' && <div className="asset-binding">
          <label>Bound project asset<select value={boundAsset} onChange={event => bindAsset(event.target.value)}><option value="">No project asset</option>{assets.map(asset => <option key={asset.path} value={asset.path}>{asset.path} · {Math.max(1, Math.round(asset.size / 1024))} KB</option>)}</select></label>
          {selectedPreview && <img className="asset-preview" src={selectedPreview} alt="Bound project asset preview" />}
          <label>Image source or URL<input value={String(selectedNode.props.src || '')} placeholder="assets/hero.png or https://…" onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { src: event.target.value, assetPath: assets.some(asset => asset.path === event.target.value) ? event.target.value : '' } })} /></label>
          <div className="button-stack">
            <button type="button" onClick={() => void refreshAssets()}><RefreshCw size={11} /> Refresh assets</button>
            <button type="button" onClick={() => void importAsset()}><Upload size={11} /> Import image…</button>
          </div>
          <small className="asset-meta">Project images are listed from the project folder (previews up to 2 MB; imported images up to 5 MB are copied into assets/). Bindings store the project-relative path in the image source.</small>
        </div>}
        {Object.entries(selectedNode.props).filter(([key]) => !['width', 'height', 'definitionId', 'navigateTo'].includes(key) && !(selectedNode.type === 'image' && ['src', 'assetPath'].includes(key))).map(([key, value]) => <label key={key}>{key}<input value={String(value)} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { [key]: event.target.value } })} /></label>)}
        {selectedNode.type !== 'component' && <div className="property-grid">
          <label>Base width<input type="number" value={Number(selectedNode.props.width) || 320} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { width: Number(event.target.value) } })} /></label>
          <label>Base height<input type="number" value={Number(selectedNode.props.height) || 48} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { height: Number(event.target.value) } })} /></label>
        </div>}
        <label>Margin<input type="number" value={Number(selectedNode.props.margin) || 0} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { margin: Number(event.target.value) } })} /></label>
        <label>Align<select value={String(selectedNode.props.align || 'left')} onChange={event => dispatch({ type: 'update', id: selectedNode.id, props: { align: event.target.value } })}><option>left</option><option>center</option><option>right</option></select></label>
        {selectedNode.type !== 'component' && <div className="inspector-section">
          <h4>RESPONSIVE OVERRIDES</h4>
          <small>Overrides apply inside each breakpoint range ({breakpointRanges}). Resizing on the canvas updates the active breakpoint.</small>
          {breakpoints.map(breakpoint => {
            const override = selectedNode.responsive?.[breakpoint.id]
            return <div className="responsive-row" key={breakpoint.id}>
              <b>{breakpoint.name}</b>
              <ResponsiveNumberInput min={24} max={4000} placeholder={`W ${breakpoint.width}`} label={`${breakpoint.name} width override`} value={override?.width} onChange={width => updateResponsive(selectedNode.id, breakpoint.id, { width })} />
              <ResponsiveNumberInput min={24} max={8000} placeholder="Height" label={`${breakpoint.name} height override`} value={override?.height} onChange={height => updateResponsive(selectedNode.id, breakpoint.id, { height })} />
              <label><input type="checkbox" checked={Boolean(override?.hidden)} onChange={event => updateResponsive(selectedNode.id, breakpoint.id, { hidden: event.target.checked })} />Hidden</label>
            </div>
          })}
        </div>}
        <div className="layer-actions">
          <button type="button" title="Move layer up" onClick={() => {
            if (!current) return
            const siblings = current.components.filter(node => node.parentId === selectedNode.parentId).sort((a, b) => a.position - b.position)
            const index = siblings.findIndex(node => node.id === selectedNode.id)
            dispatch({ type: 'move', id: selectedNode.id, parentId: selectedNode.parentId, position: Math.max(0, index - 1) })
          }}><ArrowUp size={13} /></button>
          <button type="button" title="Move layer down" onClick={() => {
            if (!current) return
            const siblings = current.components.filter(node => node.parentId === selectedNode.parentId).sort((a, b) => a.position - b.position)
            const index = siblings.findIndex(node => node.id === selectedNode.id)
            dispatch({ type: 'move', id: selectedNode.id, parentId: selectedNode.parentId, position: index + 1 })
          }}><ArrowDown size={13} /></button>
          <button type="button" onClick={() => { const copyId = makeId(); let first = true; dispatch({ type: 'duplicate', id: selectedNode.id, newId: () => { if (first) { first = false; return copyId } return makeId() } }); setSelected(copyId) }}><Copy size={13} /> Duplicate</button>
          <button type="button" onClick={() => { dispatch({ type: 'delete', id: selectedNode.id }); setSelected('') }}><Trash2 size={13} /> Delete</button>
        </div>
      </div> : <div className="p4-empty small">Select a layer to edit its properties.</div>}
    </aside>
  </div>
}
