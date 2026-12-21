const path = require('node:path')

const containerTypes = new Set(['container', 'card', 'list', 'navbar', 'tabs', 'dialog', 'form', 'scroll'])
const BASE_COMPONENT_TYPES = ['text', 'button', 'input', 'image', 'card', 'container', 'list', 'navbar', 'tabs', 'dialog', 'form', 'table', 'icon', 'scroll']
const allowedComponentTypes = new Set([...BASE_COMPONENT_TYPES, 'component'])
const BUILDER_BREAKPOINTS = Object.freeze([
  Object.freeze({ id: 'mobile', name: 'Mobile', width: 390 }),
  Object.freeze({ id: 'tablet', name: 'Tablet', width: 768 }),
  Object.freeze({ id: 'desktop', name: 'Desktop', width: 1024 }),
])
const DEFINITION_NODE_LIMIT = 200
const PROPERTY_BYTE_LIMIT = 12000
const IMAGE_ASSETS = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.bmp', 'image/bmp'],
])
const MAX_ASSET_PREVIEW_BYTES = 2 * 1024 * 1024
const MAX_ASSET_IMPORT_BYTES = 5 * 1024 * 1024

function validateDesignTree(components) {
  if (!Array.isArray(components)) throw new Error('Components must be a list.')
  const byId = new Map()
  for (const node of components) {
    if (!node?.id || byId.has(node.id)) throw new Error('Component ids must be unique within a screen.')
    byId.set(node.id, node)
  }
  for (const node of components) {
    if (!node.parentId) continue
    const parent = byId.get(node.parentId)
    if (!parent || !containerTypes.has(parent.type)) throw new Error(`Component “${node.id}” has an invalid group parent.`)
    const seen = new Set([node.id])
    let ancestor = parent, depth = 1
    while (ancestor) {
      if (seen.has(ancestor.id)) throw new Error('Component groups cannot contain a cycle.')
      seen.add(ancestor.id)
      if (++depth > 32) throw new Error('Component nesting is limited to 32 levels.')
      ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : null
    }
  }
  return true
}

function designReducer(state, action) {
  const nodes = state.components
  switch (action.type) {
    case 'add': {
      const parentId = action.parentId || null, parent = parentId ? nodes.find(node => node.id === parentId) : null
      if (parentId && (!parent || !containerTypes.has(parent.type))) return state
      return { ...state, components: [...nodes, { id: action.component.id, type: action.component.type, props: { ...action.component.props }, parentId, position: nodes.filter(node => node.parentId === parentId).length }] }
    }
    case 'update':
      return { ...state, components: nodes.map(node => node.id === action.id ? { ...node, props: { ...node.props, ...action.props } } : node) }
    case 'delete': {
      const remove = new Set([action.id])
      let changed = true
      while (changed) {
        changed = false
        for (const node of nodes) if (node.parentId && remove.has(node.parentId) && !remove.has(node.id)) { remove.add(node.id); changed = true }
      }
      return { ...state, components: nodes.filter(node => !remove.has(node.id)) }
    }
    case 'move': {
      const moving = nodes.find(node => node.id === action.id), parentId = action.parentId || null, parent = parentId ? nodes.find(node => node.id === parentId) : null
      if (!moving || (parentId && (!parent || !containerTypes.has(parent.type) || parentId === moving.id))) return state
      let ancestor = parent
      while (ancestor) {
        if (ancestor.id === moving.id) return state
        ancestor = nodes.find(node => node.id === ancestor?.parentId) || null
      }
      const next = nodes.map(node => node.id === action.id ? { ...node, parentId, position: Math.max(0, Number(action.position) || 0) } : node)
      return { ...state, components: next.sort((a, b) => a.parentId === b.parentId ? a.position - b.position : (a.parentId || '').localeCompare(b.parentId || '')) }
    }
    case 'replace':
      return action.state
    default:
      return state
  }
}

function normalizeBreakpoints(value) {
  if (value === undefined || value === null) return BUILDER_BREAKPOINTS.map(item => ({ ...item }))
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) throw new Error('A design needs between 1 and 4 breakpoints.')
  const ids = new Set(), widths = new Set(), result = []
  for (const item of value) {
    if (!item || typeof item !== 'object') throw new Error('Invalid breakpoint.')
    const id = String(item.id || '').trim(), name = String(item.name || '').trim().slice(0, 40), width = Math.round(Number(item.width))
    if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(id)) throw new Error('Breakpoint ids must be short lowercase identifiers.')
    if (ids.has(id)) throw new Error('Breakpoint ids must be unique.')
    if (!name) throw new Error('Each breakpoint needs a name.')
    if (!Number.isFinite(width) || width < 240 || width > 1600) throw new Error('Breakpoint widths must be between 240 and 1600 pixels.')
    if (widths.has(width)) throw new Error('Breakpoint widths must be unique.')
    ids.add(id); widths.add(width); result.push({ id, name, width })
  }
  return result
}

function normalizeResponsive(value, allowedBreakpointIds) {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Responsive overrides must be an object.')
  const allowed = allowedBreakpointIds === undefined || allowedBreakpointIds === null ? null : new Set(allowedBreakpointIds)
  const result = {}
  for (const [key, override] of Object.entries(value)) {
    if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(key)) throw new Error('Invalid responsive breakpoint key.')
    if (allowed && !allowed.has(key)) continue
    if (!override || typeof override !== 'object' || Array.isArray(override)) throw new Error('Responsive override must be an object.')
    const next = {}
    if (override.width !== undefined && override.width !== null && override.width !== '') {
      const width = Math.round(Number(override.width))
      if (!Number.isFinite(width) || width < 24 || width > 4000) throw new Error('Responsive widths must be between 24 and 4000 pixels.')
      next.width = width
    }
    if (override.height !== undefined && override.height !== null && override.height !== '') {
      const height = Math.round(Number(override.height))
      if (!Number.isFinite(height) || height < 24 || height > 8000) throw new Error('Responsive heights must be between 24 and 8000 pixels.')
      next.height = height
    }
    if (override.hidden !== undefined) {
      if (typeof override.hidden !== 'boolean') throw new Error('Responsive hidden must be true or false.')
      if (override.hidden) next.hidden = true
      else next.hidden = false
    }
    if (Object.keys(next).length) result[key] = next
  }
  return result
}

function normalizeDefinitionTree(components) {
  if (!Array.isArray(components) || components.length < 1 || components.length > DEFINITION_NODE_LIMIT) throw new Error(`Reusable components need between 1 and ${DEFINITION_NODE_LIMIT} nodes.`)
  const normalized = components.map(node => {
    if (!node || typeof node !== 'object') throw new Error('Invalid component.')
    if (node.type === 'component') throw new Error('Reusable components cannot contain other reusable component instances.')
    if (!allowedComponentTypes.has(node.type)) throw new Error(`Unsupported component type: ${node.type}`)
    const id = String(node.id || '')
    if (!id || id.length > 100) throw new Error('Invalid component id.')
    const props = node.props && typeof node.props === 'object' && !Array.isArray(node.props) ? { ...node.props } : {}
    if (Buffer.byteLength(JSON.stringify(props)) > PROPERTY_BYTE_LIMIT) throw new Error('Component properties exceed the 12 KB limit.')
    return { id, type: node.type, parentId: node.parentId || null, position: Math.max(0, Math.trunc(Number(node.position) || 0)), props, responsive: normalizeResponsive(node.responsive) }
  })
  validateDesignTree(normalized)
  return normalized
}

function definitionLookup(definitions) {
  const result = new Map()
  const add = (id, value) => result.set(String(id), Array.isArray(value) ? value : (value?.components || []))
  if (definitions instanceof Map) {
    for (const [id, value] of definitions) add(id, value)
  } else if (Array.isArray(definitions)) {
    for (const item of definitions) if (item && item.id) add(item.id, item.components)
  } else if (definitions && typeof definitions === 'object') {
    for (const [id, value] of Object.entries(definitions)) add(id, value)
  }
  return result
}

const MAX_RESOLVED_COMPONENTS = 5000

function sortComponentsParentFirst(components) {
  const nodes = Array.isArray(components) ? components : []
  const byId = new Map(nodes.map(node => [node.id, node]))
  const depthOf = node => {
    let value = 0, current = node
    const seen = new Set()
    while (current?.parentId && !seen.has(current.id)) {
      seen.add(current.id)
      current = byId.get(current.parentId)
      value++
    }
    return value
  }
  return nodes
    .map((node, index) => ({ node, index, depth: depthOf(node) }))
    .sort((a, b) => a.depth - b.depth || (Number(a.node.position) || 0) - (Number(b.node.position) || 0) || String(a.node.id).localeCompare(String(b.node.id)) || a.index - b.index)
    .map(item => item.node)
}

function resolveDesignComponents(components, definitions) {
  const lookup = definitionLookup(definitions)
  const output = [], positions = new Map()
  const pushNode = node => {
    if (output.length >= MAX_RESOLVED_COMPONENTS) throw new Error(`Expanded reusable components exceed the ${MAX_RESOLVED_COMPONENTS}-node generation limit.`)
    const key = node.parentId || ''
    const position = positions.get(key) || 0
    positions.set(key, position + 1)
    output.push({ ...node, position })
  }
  const byParent = new Map()
  for (const node of components || []) {
    const key = node.parentId || ''
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key).push(node)
  }
  const sortGroup = list => list.sort((a, b) => Number(a.position) - Number(b.position) || String(a.id).localeCompare(String(b.id)))
  for (const list of byParent.values()) sortGroup(list)

  function emitDefinitionTree(tree, prefix, rootParentId, depth) {
    if (depth > 8) return
    const grouped = new Map()
    for (const node of tree) {
      const key = node.parentId || ''
      if (!grouped.has(key)) grouped.set(key, [])
      grouped.get(key).push(node)
    }
    for (const list of grouped.values()) sortGroup(list)
    function emit(parentKey, mappedParentId, level) {
      if (level > 16) return
      for (const node of grouped.get(parentKey || '') || []) {
        if (node.type === 'component') continue
        const mappedId = `${prefix}${node.id}`
        pushNode({ ...node, id: mappedId, parentId: mappedParentId, props: { ...node.props }, _fromDefinition: true })
        emit(node.id, mappedId, level + 1)
      }
    }
    emit(null, rootParentId, 1)
  }

  function emitOriginal(node, mappedParentId, prefix, depth) {
    if (depth > 32) return
    if (node.type === 'component') {
      const definitionId = String(node.props?.definitionId || '')
      const tree = lookup.get(definitionId)
      if (!Array.isArray(tree) || !tree.length) {
        pushNode({ id: `${prefix}${node.id}`, type: 'text', parentId: mappedParentId, props: { text: 'Reusable component not found', color: '#b63b47', fontSize: 13 }, _missingDefinition: true })
        return
      }
      emitDefinitionTree(tree, `${prefix}${node.id}~`, mappedParentId, depth + 1)
      return
    }
    const mappedId = `${prefix}${node.id}`
    pushNode({ ...node, id: mappedId, parentId: mappedParentId, props: { ...node.props } })
    for (const child of byParent.get(node.id) || []) emitOriginal(child, mappedId, prefix, depth + 1)
  }

  for (const root of byParent.get('') || []) emitOriginal(root, null, '', 0)
  return output
}

function esc(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function jsxStringAttr(name, value) {
  return `${name}={${JSON.stringify(String(value))}}`
}

function cssToken(id) {
  return String(id || 'node').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90) || 'node'
}

function navigationLookup(value) {
  const result = new Map()
  if (value instanceof Map) for (const [key, index] of value) { const numeric = Number(index); if (Number.isInteger(numeric) && numeric >= 0) result.set(String(key), numeric) }
  else if (value && typeof value === 'object') for (const [key, index] of Object.entries(value)) { const numeric = Number(index); if (Number.isInteger(numeric) && numeric >= 0) result.set(String(key), numeric) }
  return result
}

function baseStyleParts(props = {}) {
  const parts = []
  if (props.background) parts.push(`backgroundColor: ${JSON.stringify(String(props.background))}`)
  if (props.color) parts.push(`color: ${JSON.stringify(String(props.color))}`)
  for (const [key, value] of [['padding', props.padding], ['margin', props.margin], ['gap', props.gap], ['width', props.width], ['height', props.height], ['fontSize', props.fontSize], ['borderRadius', props.radius]]) {
    if (value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value))) parts.push(`${key}: ${Number(value)}`)
  }
  if (props.align) parts.push(`textAlign: ${JSON.stringify(String(props.align))}`)
  return parts
}

function hasBreakpointOverride(override) {
  return Boolean(override && (override.width !== undefined || override.height !== undefined || override.hidden === true))
}

function responsiveCssRules(node, breakpoints) {
  const responsive = node.responsive && typeof node.responsive === 'object' ? node.responsive : {}
  const sorted = [...breakpoints].sort((a, b) => a.width - b.width)
  const rules = []
  sorted.forEach((breakpoint, index) => {
    const override = responsive[breakpoint.id]
    if (!hasBreakpointOverride(override)) return
    const declarations = []
    if (override.width !== undefined) declarations.push(`width: ${Number(override.width)}px !important`)
    if (override.height !== undefined) declarations.push(`height: ${Number(override.height)}px !important`)
    if (override.hidden === true) declarations.push('display: none !important')
    if (!declarations.length) return
    let condition = ''
    if (sorted.length > 1) {
      if (index === 0) condition = `(max-width: ${sorted[1].width - 1}px)`
      else if (index === sorted.length - 1) condition = `(min-width: ${breakpoint.width}px)`
      else condition = `(min-width: ${breakpoint.width}px) and (max-width: ${sorted[index + 1].width - 1}px)`
    }
    const rule = `.nv-${cssToken(node.id)} { ${declarations.join('; ')}; }`
    rules.push(condition ? `@media ${condition} { ${rule} }` : rule)
  })
  return rules
}

function responsiveObjectText(override) {
  if (!hasBreakpointOverride(override)) return '{}'
  const parts = []
  if (override.width !== undefined) parts.push(`width: ${Number(override.width)}`)
  if (override.height !== undefined) parts.push(`height: ${Number(override.height)}`)
  if (override.hidden === true) parts.push("display: 'none'")
  return `{ ${parts.join(', ')} }`
}

function nativeResponsiveSpread(node, breakpoints) {
  const responsive = node.responsive && typeof node.responsive === 'object' ? node.responsive : {}
  const sorted = [...breakpoints].sort((a, b) => a.width - b.width)
  if (!sorted.some(breakpoint => hasBreakpointOverride(responsive[breakpoint.id]))) return ''
  if (sorted.length === 1) return `...${responsiveObjectText(responsive[sorted[0].id])}`
  let expression = responsiveObjectText(responsive[sorted[0].id])
  for (let index = 1; index < sorted.length; index++) {
    expression = `novaViewport >= ${sorted[index].width} ? ${responsiveObjectText(responsive[sorted[index].id])} : ${expression}`
  }
  return `...(${expression})`
}

function nativeTagFor(type) {
  return { text: 'Text', button: 'Pressable', input: 'TextInput', image: 'Image', card: 'View', container: 'View', list: 'View', navbar: 'View', tabs: 'View', dialog: 'View', form: 'View', table: 'View', icon: 'Text', scroll: 'ScrollView' }[type] || 'View'
}

function webTagFor(type) {
  return { text: 'p', button: 'button', input: 'input', image: 'img', card: 'section', container: 'div', list: 'ul', navbar: 'nav', tabs: 'nav', dialog: 'dialog', form: 'form', table: 'table', icon: 'span', scroll: 'div' }[type] || 'div'
}

function buildScreen(screen, components, framework, options = {}) {
  const native = framework === 'react-native'
  const breakpoints = normalizeBreakpoints(options.breakpoints || BUILDER_BREAKPOINTS)
  const resolved = resolveDesignComponents(components, options.definitions)
  const navigation = navigationLookup(options.navigation)
  const byParent = new Map()
  for (const node of resolved) {
    const key = node.parentId || ''
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key).push(node)
  }
  for (const list of byParent.values()) list.sort((a, b) => a.position - b.position || String(a.id).localeCompare(String(b.id)))

  const navigationTarget = node => {
    if (node.type !== 'button') return undefined
    const targetId = node.props?.navigateTo
    if (targetId === undefined || targetId === null || targetId === '') return undefined
    return navigation.get(String(targetId))
  }
  const usesNavigation = resolved.some(node => navigationTarget(node) !== undefined)
  const needsHook = native && breakpoints.length > 1 && resolved.some(node => breakpoints.some(breakpoint => hasBreakpointOverride(node.responsive?.[breakpoint.id])))
  const cssRules = native ? [] : resolved.flatMap(node => responsiveCssRules(node, breakpoints))
  const usedNativeTags = new Set(['ScrollView'])

  function renderNode(node, depth) {
    const indent = ' '.repeat(depth * 2)
    const props = node.props || {}
    const isNative = native
    const tag = isNative ? nativeTagFor(node.type) : webTagFor(node.type)
    if (isNative) usedNativeTags.add(tag)
    const styleParts = baseStyleParts(props)
    if (isNative) {
      const spread = nativeResponsiveSpread(node, breakpoints)
      if (spread) styleParts.push(spread)
    }
    const style = `{${styleParts.join(', ')}}`
    const attrs = []
    if (!isNative) {
      const rules = responsiveCssRules(node, breakpoints)
      if (rules.length) attrs.push(jsxStringAttr('className', `nv-${cssToken(node.id)}`))
    }
    const children = byParent.get(node.id) || []
    const hasChildren = children.length > 0

    if (node.type === 'image') {
      const source = String(props.src || props.assetPath || '')
      const label = String(props.alt || props.label || '')
      if (isNative) {
        if (source) return `${indent}<Image source={{ uri: ${JSON.stringify(source)} }} accessibilityLabel={${JSON.stringify(label || 'Image')}} style={${style}}${attrs.length ? ' ' + attrs.join(' ') : ''} />`
        return `${indent}<View accessibilityLabel={${JSON.stringify(label || 'Image placeholder')}} style={${style}}${attrs.length ? ' ' + attrs.join(' ') : ''} />`
      }
      if (source) return `${indent}<img src={${JSON.stringify(source)}} alt={${JSON.stringify(label)}} style={${style}}${attrs.length ? ' ' + attrs.join(' ') : ''} />`
      return `${indent}<div role="img" aria-label={${JSON.stringify(label || 'Image placeholder')}} style={${style}}${attrs.length ? ' ' + attrs.join(' ') : ''} />`
    }

    if (node.type === 'input') {
      const placeholder = String(props.placeholder || 'Enter text')
      const allAttrs = [`placeholder={${JSON.stringify(placeholder)}}`, ...attrs]
      return isNative
        ? `${indent}<TextInput ${allAttrs.join(' ')} style={${style}} />`
        : `${indent}<input ${allAttrs.join(' ')} style={${style}} />`
    }

    if (node.type === 'button') {
      const target = navigationTarget(node)
      const handler = target !== undefined ? (isNative ? `onPress={() => onNavigate(${target})}` : `onClick={() => onNavigate(${target})}`) : ''
      const allAttrs = [handler, ...attrs].filter(Boolean)
      const label = esc(props.label || 'Button')
      if (isNative) return `${indent}<Pressable${allAttrs.length ? ' ' + allAttrs.join(' ') : ''} style={${style}}><Text>${label}</Text></Pressable>`
      return `${indent}<button type="button"${allAttrs.length ? ' ' + allAttrs.join(' ') : ''} style={${style}}>${label}</button>`
    }

    const content = hasChildren
      ? `\n${children.map(child => renderNode(child, depth + 1)).join('\n')}\n${indent}`
      : esc(props.text || props.label || props.placeholder || node.type)
    const allAttrs = attrs.length ? ' ' + attrs.join(' ') : ''
    return `${indent}<${tag}${allAttrs} style={${style}}>${content}</${tag}>`
  }

  const name = options.functionName || String(screen?.name || 'GeneratedScreen').replace(/[^a-zA-Z0-9_$]/g, '') || 'GeneratedScreen'
  const parameters = usesNavigation ? '{ onNavigate = () => {} } = {}' : ''
  const declaration = options.exported === false ? `function ${name}(${parameters})` : `export default function ${name}(${parameters})`
  const background = JSON.stringify(String(screen?.background || '#ffffff'))
  const wrapperOpen = native ? 'ScrollView' : 'main'
  const topLevel = (byParent.get('') || []).map(node => renderNode(node, 2)).join('\n')
  const bodyLines = []
  if (needsHook) bodyLines.push('  const { width: novaViewport } = useWindowDimensions()')
  bodyLines.push(`  return <${wrapperOpen} style={{ flex: 1, padding: 20, backgroundColor: ${background} }}>`)
  if (!native && cssRules.length) bodyLines.push(`    <style>{\`${cssRules.join('\n')}\`}</style>`)
  if (topLevel) bodyLines.push(topLevel)
  bodyLines.push(`  </${wrapperOpen}>`)
  return {
    code: `${declaration} {\n${bodyLines.join('\n')}\n}`,
    name,
    needsHook,
    usesNavigation,
    usedNativeTags,
  }
}

function generateScreenCode(screen, components, framework = 'react', options = {}) {
  if (framework !== 'react' && framework !== 'react-native') throw new Error('Unsupported app framework.')
  const parts = buildScreen(screen, components, framework, options)
  const nativeImports = ['View', 'Text', 'TextInput', 'Pressable', 'ScrollView', 'Image']
  if (parts.needsHook) nativeImports.push('useWindowDimensions')
  const imports = `${framework === 'react-native' ? `import React from 'react'\nimport { ${nativeImports.join(', ')} } from 'react-native'` : "import React from 'react'"}`
  return `${imports}\n\n${parts.code}\n`
}

function generateAppCode(screens, framework = 'react', options = {}) {
  if (!Array.isArray(screens) || screens.length < 1 || screens.length > 40) throw new Error('An app needs between 1 and 40 screens.')
  if (framework !== 'react' && framework !== 'react-native') throw new Error('Unsupported app framework.')
  const native = framework === 'react-native'
  const navigation = new Map()
  screens.forEach((screen, index) => { if (screen?.id) navigation.set(String(screen.id), index) })
  const used = new Set()
  let needsHookAny = false
  const nativeTags = new Set(['View', 'Text', 'Pressable', 'ScrollView'])
  const pages = screens.map((screen, index) => {
    const cleaned = String(screen?.name || '').replace(/[^a-zA-Z0-9_$]/g, '')
    const name = `NovaScreen${cleaned || index + 1}`
    let unique = name, suffix = 2
    while (used.has(unique)) unique = `${name}${suffix++}`
    used.add(unique)
    const parts = buildScreen(screen, screen?.components || [], framework, { ...options, navigation, functionName: unique, exported: false })
    if (parts.needsHook) needsHookAny = true
    for (const tag of parts.usedNativeTags) nativeTags.add(tag)
    return { code: parts.code, name: unique, label: String(screen?.name || `Screen ${index + 1}`) }
  })
  const declarations = pages.map(page => page.code).join('\n\n')
  const nav = native
    ? `<View style={{ flexDirection: 'row', justifyContent: 'space-around', padding: 12, backgroundColor: '#ffffff' }}>${pages.map((page, index) => `<Pressable key="${page.name}" onPress={() => setActive(${index})} style={{ padding: 10 }}><Text>${esc(page.label)}</Text></Pressable>`).join('')}</View>`
    : `<nav style={{ display: 'flex', gap: 8, padding: 12 }}>${pages.map((page, index) => `<button key="${page.name}" type="button" onClick={() => setActive(${index})}>${esc(page.label)}</button>`).join('')}</nav>`
  const imports = native
    ? `import React, { useState } from 'react'\nimport { ${[...nativeTags, ...(needsHookAny ? ['useWindowDimensions'] : [])].join(', ')} } from 'react-native'`
    : "import React, { useState } from 'react'"
  const pageList = pages.map(page => `<${page.name} onNavigate={setActive} />`).join(', ')
  return `${imports}\n\n${declarations}\n\nexport default function GeneratedApp() {\n  const [active, setActive] = useState(0)\n  const pages = [${pageList}]\n  return ${native ? `<View style={{ flex: 1 }}>{pages[active]}${nav}</View>` : `<div style={{ minHeight: '100vh' }}>{pages[active]}${nav}</div>`}\n}\n`
}

function isImageAssetPath(value) {
  return IMAGE_ASSETS.has(path.extname(String(value || '')).toLowerCase())
}

function assetMimeType(value) {
  return IMAGE_ASSETS.get(path.extname(String(value || '')).toLowerCase()) || null
}

function safeAssetFilename(name) {
  const raw = String(name || 'image').split(/[\\/]/).pop() || 'image'
  const extension = path.extname(raw).toLowerCase()
  const stem = raw.slice(0, raw.length - extension.length).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'image'
  const safeExtension = IMAGE_ASSETS.has(extension) ? extension : '.png'
  return `${stem}${safeExtension}`
}

function uniqueAssetName(existing, filename) {
  const base = safeAssetFilename(filename)
  const names = new Set((existing || []).map(name => String(name).toLowerCase()))
  if (!names.has(base.toLowerCase())) return base
  const extension = path.extname(base), stem = base.slice(0, base.length - extension.length)
  for (let index = 2; index < 10000; index++) {
    const candidate = `${stem}-${index}${extension}`
    if (!names.has(candidate.toLowerCase())) return candidate
  }
  throw new Error('Could not find a free asset filename.')
}

module.exports = {
  containerTypes,
  BASE_COMPONENT_TYPES,
  allowedComponentTypes,
  BUILDER_BREAKPOINTS,
  DEFINITION_NODE_LIMIT,
  PROPERTY_BYTE_LIMIT,
  MAX_ASSET_PREVIEW_BYTES,
  MAX_ASSET_IMPORT_BYTES,
  MAX_RESOLVED_COMPONENTS,
  validateDesignTree,
  designReducer,
  normalizeBreakpoints,
  normalizeResponsive,
  normalizeDefinitionTree,
  sortComponentsParentFirst,
  resolveDesignComponents,
  generateScreenCode,
  generateAppCode,
  isImageAssetPath,
  assetMimeType,
  safeAssetFilename,
  uniqueAssetName,
}
