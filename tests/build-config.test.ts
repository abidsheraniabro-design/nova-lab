import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')

describe('packaged renderer build config', () => {
  it('uses relative Vite base for file:// Electron loads', () => {
    const config = readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
    expect(config).toMatch(/base\s*:\s*['"]\.\/['"]/)
  })

  it('keeps index.html favicon path relative', () => {
    const html = readFileSync(path.join(root, 'index.html'), 'utf8')
    expect(html).toContain('href="./favicon.svg"')
    expect(html).not.toContain('href="/favicon.svg"')
  })

  it('built dist/index.html uses relative asset URLs when present', () => {
    const distIndex = path.join(root, 'dist', 'index.html')
    if (!existsSync(distIndex)) {
      // dist may not be built in this workspace; build step verifies this explicitly.
      return
    }
    const html = readFileSync(distIndex, 'utf8')
    expect(html).not.toMatch(/\s(?:src|href)="\/assets\//)
    expect(html).toMatch(/\s(?:src|href)="\.\/assets\//)
  })
})
