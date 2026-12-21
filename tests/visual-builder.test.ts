import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import {
  BUILDER_BREAKPOINTS,
  assetMimeType,
  generateAppCode,
  generateScreenCode,
  isImageAssetPath,
  normalizeBreakpoints,
  normalizeDefinitionTree,
  normalizeResponsive,
  resolveDesignComponents,
  safeAssetFilename,
  sortComponentsParentFirst,
  uniqueAssetName,
  validateDesignTree,
} from '../electron/phase4-services.cjs'

const transpile = (code: string) => ts.transpileModule(code, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).diagnostics

const definition = {
  id: 'hero-card',
  components: [
    { id: 'box', type: 'container', parentId: null, position: 0, props: { padding: 14, background: '#ffffff' } },
    { id: 'title', type: 'text', parentId: 'box', position: 0, props: { text: 'Reusable hello', margin: 4 } },
    { id: 'badge', type: 'text', parentId: 'box', position: 1, props: { text: 'Hidden on phones' }, responsive: { mobile: { hidden: true } } },
  ],
}

describe('visual builder 2 breakpoints and responsive overrides', () => {
  it('normalizes default and custom breakpoints and rejects invalid ranges', () => {
    expect(normalizeBreakpoints(undefined)).toEqual(BUILDER_BREAKPOINTS)
    expect(normalizeBreakpoints([{ id: 'tiny', name: ' Tiny ', width: '360.4' }, { id: 'wide', name: 'Wide', width: 1280 }])).toEqual([
      { id: 'tiny', name: 'Tiny', width: 360 },
      { id: 'wide', name: 'Wide', width: 1280 },
    ])
    expect(() => normalizeBreakpoints([])).toThrow(/between 1 and 4/)
    expect(() => normalizeBreakpoints([{ id: 'a', name: 'A', width: 390 }, { id: 'a', name: 'B', width: 700 }])).toThrow(/unique/)
    expect(() => normalizeBreakpoints([{ id: 'a', name: 'A', width: 390 }, { id: 'b', name: 'B', width: 390 }])).toThrow(/unique/)
    expect(() => normalizeBreakpoints([{ id: 'A', name: 'A', width: 390 }])).toThrow(/lowercase/)
    expect(() => normalizeBreakpoints([{ id: 'a', name: '', width: 390 }])).toThrow(/name/)
    expect(() => normalizeBreakpoints([{ id: 'a', name: 'A', width: 239 }])).toThrow(/240 and 1600/)
    expect(() => normalizeBreakpoints([{ id: 'a', name: 'A', width: 1601 }])).toThrow(/240 and 1600/)
  })

  it('normalizes per-breakpoint width, height, and hidden overrides', () => {
    expect(normalizeResponsive(undefined)).toEqual({})
    expect(normalizeResponsive({
      mobile: { width: '320', height: 600.4, hidden: true },
      tablet: { hidden: false },
      desktop: {},
      unknown: { width: 100 },
    }, ['mobile', 'tablet', 'desktop'])).toEqual({
      mobile: { width: 320, height: 600, hidden: true },
      tablet: { hidden: false },
    })
    expect(() => normalizeResponsive([])).toThrow(/object/)
    expect(() => normalizeResponsive({ 'Bad Key': { width: 100 } })).toThrow(/key/)
    expect(() => normalizeResponsive({ mobile: { width: 23 } })).toThrow(/24 and 4000/)
    expect(() => normalizeResponsive({ mobile: { height: 8001 } })).toThrow(/24 and 8000/)
    expect(() => normalizeResponsive({ mobile: { hidden: 'yes' } })).toThrow(/true or false/)
  })
})

describe('reusable component definitions', () => {
  it('accepts primitive-only trees and rejects nested instances, cycles, and invalid parents', () => {
    const normalized = normalizeDefinitionTree([
      { id: 'box', type: 'container', parentId: null, position: 0, props: {}, responsive: { mobile: { width: 300, hidden: true } } },
      { id: 'title', type: 'text', parentId: 'box', position: 0, props: { text: 'Hello' } },
    ])
    expect(normalized.map((node: { id: string }) => node.id)).toEqual(['box', 'title'])
    expect(normalized[0].responsive).toEqual({ mobile: { width: 300, hidden: true } })
    expect(validateDesignTree(normalized)).toBe(true)
    expect(() => normalizeDefinitionTree([{ id: 'nested', type: 'component', parentId: null, position: 0, props: { definitionId: 'hero-card' } }])).toThrow(/cannot contain/)
    expect(() => normalizeDefinitionTree([{ id: 'text', type: 'text', parentId: 'missing', position: 0, props: {} }])).toThrow(/invalid group parent/)
    expect(() => normalizeDefinitionTree([])).toThrow(/between 1 and 200/)
    expect(() => normalizeDefinitionTree([{ id: 'big', type: 'text', parentId: null, position: 0, props: { text: 'x'.repeat(13000) } }])).toThrow(/12 KB/)
  })

  it('expands component instances into uniquely prefixed primitive nodes', () => {
    const components = [
      { id: 'shell', type: 'container', parentId: null, position: 0, props: { padding: 8 } },
      { id: 'instance', type: 'component', parentId: 'shell', position: 0, props: { definitionId: definition.id } },
      { id: 'footer', type: 'text', parentId: null, position: 1, props: { text: 'Footer' } },
    ]
    const resolved = resolveDesignComponents(components, [definition])
    expect(resolved.map((node: { id: string; parentId: string | null }) => [node.id, node.parentId])).toEqual([
      ['shell', null],
      ['instance~box', 'shell'],
      ['instance~title', 'instance~box'],
      ['instance~badge', 'instance~box'],
      ['footer', null],
    ])
    expect(resolved.every((node: { type: string }) => node.type !== 'component')).toBe(true)
    expect(resolved.find((node: { id: string }) => node.id === 'instance~badge').responsive).toEqual({ mobile: { hidden: true } })
    const placeholder = resolveDesignComponents([
      { id: 'missing', type: 'component', parentId: null, position: 0, props: { definitionId: 'gone' } },
    ], [])
    expect(placeholder).toHaveLength(1)
    expect(placeholder[0].props.text).toMatch(/not found/i)
    expect(placeholder[0]._missingDefinition).toBe(true)
  })

  it('caps pathological expansion of repeated reusable instances', () => {
    const large = Array.from({ length: 200 }, (_, index) => ({
      id: `n${index}`, type: 'text', parentId: null, position: index, props: { text: String(index) },
    }))
    const instances = Array.from({ length: 26 }, (_, index) => ({
      id: `c${index}`, type: 'component', parentId: null, position: index, props: { definitionId: 'large' },
    }))
    expect(() => resolveDesignComponents(instances, { large })).toThrow(/5000-node/)
  })
})

describe('visual builder 2 code generation', () => {
  const screens = [
    {
      id: 'home',
      name: 'Home Screen',
      background: '#ffffff',
      components: [
        {
          id: 'cta',
          type: 'button',
          parentId: null,
          position: 0,
          props: { label: 'Open profile', navigateTo: 'profile', background: '#7158ee', color: '#ffffff' },
          responsive: { mobile: { hidden: true }, tablet: { width: 320, height: 48 } },
        },
        { id: 'card', type: 'component', parentId: null, position: 1, props: { definitionId: definition.id } },
        { id: 'hero', type: 'image', parentId: null, position: 2, props: { src: 'assets/hero.png', assetPath: 'assets/hero.png', alt: 'Hero' } },
      ],
    },
    {
      id: 'profile',
      name: 'Profile Screen',
      components: [
        { id: 'back', type: 'button', parentId: null, position: 0, props: { label: 'Back home', navigateTo: 'home' } },
        { id: 'ghost', type: 'button', parentId: null, position: 1, props: { label: 'Nowhere', navigateTo: 'missing-screen' } },
      ],
    },
  ]

  it('generates navigable multi-screen React code with expanded components and media queries', () => {
    const code = generateAppCode(screens, 'react', { definitions: [definition], breakpoints: BUILDER_BREAKPOINTS })
    expect(code).toContain('function NovaScreenHomeScreen(')
    expect(code).toContain('function NovaScreenProfileScreen(')
    expect(code).toContain('onClick={() => onNavigate(1)}')
    expect(code).toContain('onClick={() => onNavigate(0)}')
    expect(code).toContain('type="button"')
    expect(code).toContain('Reusable hello')
    expect(code).toContain('Hidden on phones')
    expect(code).not.toContain('<component')
    expect(code).toContain('@media (max-width: 767px)')
    expect(code).toContain('@media (min-width: 768px) and (max-width: 1023px)')
    expect(code).toMatch(/\.nv-cta \{ width: 320px !important; height: 48px !important; \}/)
    expect(code).toMatch(/\.nv-cta \{ display: none !important; \}/)
    expect(code).toMatch(/\.nv-card_badge \{ display: none !important; \}/)
    expect(code).toContain('<img src={"assets/hero.png"} alt={"Hero"}')
    expect(transpile(code)).toEqual([])
  })

  it('generates responsive React Native code with navigation handlers and viewport conditionals', () => {
    const code = generateAppCode(screens, 'react-native', { definitions: [definition], breakpoints: BUILDER_BREAKPOINTS })
    expect(code).toContain("from 'react-native'")
    expect(code).toContain('useWindowDimensions')
    expect(code).toContain('onPress={() => onNavigate(1)}')
    expect(code).toContain('onPress={() => onNavigate(0)}')
    expect(code).toMatch(/<Text[^>]*>Reusable hello<\/Text>/)
    expect(code).toContain("novaViewport >= 1024 ? {} : novaViewport >= 768 ? { width: 320, height: 48 } : { display: 'none' }")
    expect(code).toContain('<Image source={{ uri: "assets/hero.png" }}')
    expect(code).not.toContain("'missing-screen'")
    expect(transpile(code)).toEqual([])
  })

  it('generates single-screen navigation props only when a target resolves', () => {
    const screen = screens[0]
    const linked = generateScreenCode(screen, screen.components, 'react', {
      definitions: [definition],
      navigation: { home: 0, profile: 1 },
    })
    expect(linked).toContain('export default function HomeScreen({ onNavigate = () => {} } = {})')
    expect(linked).toContain('onClick={() => onNavigate(1)}')
    expect(transpile(linked)).toEqual([])
    const native = generateScreenCode(screen, screen.components, 'react-native', {
      definitions: [definition],
      navigation: { home: 0, profile: 1 },
    })
    expect(native).toContain('onPress={() => onNavigate(1)}')
    expect(transpile(native)).toEqual([])
    const unlinkedScreen = {
      name: 'Profile Screen',
      components: [{ id: 'ghost-only', type: 'button', parentId: null, position: 0, props: { label: 'Nowhere', navigateTo: 'missing-screen' } }],
    }
    const unlinked = generateScreenCode(unlinkedScreen, unlinkedScreen.components, 'react', { navigation: { home: 0 } })
    expect(unlinked).toContain('export default function ProfileScreen()')
    expect(unlinked).not.toContain('onNavigate=')
    expect(unlinked).not.toContain('onClick={() => onNavigate')
  })
})

describe('parent-first component ordering for persistence', () => {
  it('orders children after their parents without changing sibling position order', () => {
    const nodes = [
      { id: 'grandchild', type: 'text', parentId: 'child', position: 0, props: {} },
      { id: 'second', type: 'text', parentId: null, position: 1, props: {} },
      { id: 'child', type: 'card', parentId: 'root', position: 0, props: {} },
      { id: 'first', type: 'text', parentId: null, position: 0, props: {} },
      { id: 'root', type: 'container', parentId: null, position: 2, props: {} },
    ]
    expect(sortComponentsParentFirst(nodes).map((node: { id: string }) => node.id)).toEqual([
      'first', 'second', 'root', 'child', 'grandchild',
    ])
    const tied = [
      { id: 'b', type: 'text', parentId: null, position: 0, props: {} },
      { id: 'a', type: 'text', parentId: null, position: 0, props: {} },
    ]
    expect(sortComponentsParentFirst(tied).map((node: { id: string }) => node.id)).toEqual(['a', 'b'])
  })

  it('keeps every parent ahead of its descendants and survives malformed parent cycles', () => {
    const nodes = [
      { id: 'leaf', type: 'text', parentId: 'mid', position: 0, props: {} },
      { id: 'mid', type: 'card', parentId: 'root', position: 0, props: {} },
      { id: 'root', type: 'container', parentId: null, position: 0, props: {} },
    ]
    const ordered = sortComponentsParentFirst([...nodes].reverse()).map((node: { id: string }) => node.id)
    expect(ordered.indexOf('root')).toBeLessThan(ordered.indexOf('mid'))
    expect(ordered.indexOf('mid')).toBeLessThan(ordered.indexOf('leaf'))
    const cyclic = [
      { id: 'a', type: 'container', parentId: 'b', position: 0, props: {} },
      { id: 'b', type: 'container', parentId: 'a', position: 0, props: {} },
    ]
    expect(sortComponentsParentFirst(cyclic)).toHaveLength(2)
  })
})

describe('visual builder asset helpers', () => {
  it('recognizes image asset paths and MIME types', () => {
    for (const name of ['hero.png', 'assets/photo.JPG', 'x.jpeg', 'a.gif', 'b.webp', 'c.svg', 'd.ico', 'e.bmp']) {
      expect(isImageAssetPath(name)).toBe(true)
    }
    for (const name of ['readme.md', 'assets/data.json', 'script.js', 'image.png.exe', '']) {
      expect(isImageAssetPath(name)).toBe(false)
    }
    expect(assetMimeType('assets/hero.PNG')).toBe('image/png')
    expect(assetMimeType('photo.jpeg')).toBe('image/jpeg')
    expect(assetMimeType('vector.svg')).toBe('image/svg+xml')
    expect(assetMimeType('file.txt')).toBeNull()
  })

  it('produces safe asset filenames without collisions', () => {
    expect(safeAssetFilename('../../My Photo (1).PNG')).toBe('My-Photo-1.png')
    expect(safeAssetFilename('fixture.tiff')).toBe('fixture.png')
    expect(safeAssetFilename('***.jpeg')).toBe('image.jpeg')
    expect(uniqueAssetName(['hero.png'], '/tmp/hero.png')).toBe('hero-2.png')
    expect(uniqueAssetName(['hero.png', 'hero-2.png'], '/tmp/hero.png')).toBe('hero-3.png')
    expect(uniqueAssetName(['Hero.PNG'], 'C:\\tmp\\Hero.PNG')).toBe('Hero-2.png')
  })
})
