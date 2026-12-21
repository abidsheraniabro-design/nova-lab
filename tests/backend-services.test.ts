import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import backend from '../electron/backend-services.cjs'

const execFileAsync = promisify(execFile)
const created: string[] = []
function makeTemp(prefix: string) {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  created.push(directory)
  return directory
}
afterEach(() => {
  while (created.length) rmSync(created.pop()!, { recursive: true, force: true })
})

const sampleSpec = {
  name: 'Ride API',
  description: 'Booking backend',
  entities: [
    {
      name: 'Ride Request',
      fields: [
        { name: 'pickup', type: 'string', required: true },
        { name: 'fare', type: 'float' },
        { name: 'paid', type: 'bool' },
        { name: 'meta', type: 'object' },
        { name: 'scheduledFor', type: 'timestamp' },
        { name: 'rideDate', type: 'date' },
        { name: 'notes', type: 'text' },
        { name: 'seats', type: 'int' },
      ],
    },
    { name: 'Driver', fields: [{ name: 'email', type: 'string', required: true, unique: true }, { name: 'displayName', type: 'string' }] },
  ],
}

describe('Backend spec normalization', () => {
  it('normalizes names, type aliases, and flags into a canonical spec', () => {
    const spec = backend.normalizeBackendSpec(sampleSpec)
    expect(spec.name).toBe('Ride API')
    expect(spec.entities.map(entity => entity.table)).toEqual(['ride_request', 'driver'])
    expect(spec.entities[0].name).toBe('Ride Request')
    expect(spec.entities[0].fields.map(field => [field.name, field.type, field.required, field.unique])).toEqual([
      ['pickup', 'string', true, false],
      ['fare', 'number', false, false],
      ['paid', 'boolean', false, false],
      ['meta', 'json', false, false],
      ['scheduled_for', 'datetime', false, false],
      ['ride_date', 'date', false, false],
      ['notes', 'text', false, false],
      ['seats', 'integer', false, false],
    ])
    expect(spec.entities[1].fields[0]).toEqual({ name: 'email', type: 'string', required: true, unique: true })
  })

  it('rejects injection-shaped names, reserved columns, duplicates, and unsupported types', () => {
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride; DROP TABLE x', fields: [{ name: 'title', type: 'string' }] }] })).toThrow(/Entity 1 needs a name/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'title" TEXT); --', type: 'string' }] }] })).toThrow(/needs a name/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'id', type: 'integer' }] }] })).toThrow(/reserved column/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'createdAt', type: 'string' }] }] })).toThrow(/reserved column/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'x', type: 'string' }, { name: 'X', type: 'text' }] }] })).toThrow(/Duplicate field/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'x', type: 'string' }] }, { name: 'ride', fields: [{ name: 'y', type: 'string' }] }] })).toThrow(/Duplicate entity/)
    expect(() => backend.normalizeBackendSpec({ entities: [{ name: 'Ride', fields: [{ name: 'x', type: 'blob' }] }] })).toThrow(/unsupported type/)
    expect(() => backend.normalizeBackendSpec({ entities: [] })).toThrow(/at least one entity/)
    expect(() => backend.normalizeBackendSpec({ entities: Array.from({ length: 13 }, (_, index) => ({ name: `Thing${index}`, fields: [{ name: 'title', type: 'string' }] })) })).toThrow(/at most 12 entities/)
  })

  it('parses fenced JSON answers from an AI agent and reports non-JSON answers', () => {
    const parsed = backend.parseBackendSpecAnswer(`Here is the plan:\n\n\`\`\`json\n${JSON.stringify(sampleSpec)}\n\`\`\`\nDone.`)
    expect(parsed.entities).toHaveLength(2)
    expect(() => backend.parseBackendSpecAnswer('No JSON here')).toThrow(/did not contain a backend JSON object/)
    expect(() => backend.parseBackendSpecAnswer('```json\n{broken}\n```')).toThrow(/not valid JSON/)
  })
})

describe('Backend code generation', () => {
  it('generates a deterministic, dependency-free file set under backend/', () => {
    const first = backend.generateBackendFiles(sampleSpec)
    const second = backend.generateBackendFiles(sampleSpec)
    expect(first.files.map(file => file.path)).toEqual([
      'backend/README.md',
      'backend/package.json',
      'backend/backend-spec.json',
      'backend/schema.sql',
      'backend/server.js',
      'backend/frontend-api.js',
      'backend/server.test.js',
      'backend/.gitignore',
    ])
    expect(first.files).toEqual(second.files)
    const schema = first.files.find(file => file.path === 'backend/schema.sql')!.content
    expect(schema).toContain('CREATE TABLE IF NOT EXISTS "ride_request"')
    expect(schema).toContain('"scheduled_for" TEXT')
    expect(schema).toContain('"seats" INTEGER')
    expect(schema).toContain('"paid" INTEGER')
    expect(schema).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "ux_driver_email" ON "driver" ("email");')
    const pkg = JSON.parse(first.files.find(file => file.path === 'backend/package.json')!.content)
    expect(pkg).toMatchObject({ name: 'ride-api-backend', type: 'module', private: true, scripts: { start: 'node server.js', test: 'node --test' } })
    expect(pkg.dependencies).toBeUndefined()
  })

  it('runs the generated backend server and client against real SQLite CRUD flows', async () => {
    const directory = makeTemp('nova-backend-test-')
    const { files } = backend.generateBackendFiles(sampleSpec)
    for (const file of files) {
      const target = path.join(directory, file.path)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, file.content)
    }
    const serverModule = await import(pathToFileURL(path.join(directory, 'backend', 'server.js')).href)
    const clientModule = await import(pathToFileURL(path.join(directory, 'backend', 'frontend-api.js')).href)
    const db = serverModule.openDatabase(':memory:')
    const server = serverModule.createServer(db)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    try {
      const address = server.address()
      const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
      const api = clientModule.createApiClient(base)
      expect(await api.health()).toEqual({ status: 'ok', entities: ['ride_request', 'driver'] })

      const ride = await api.ride_request.create({ pickup: 'Airport', fare: 12.5, paid: true, meta: { seats: 2 }, scheduled_for: '2026-01-15T10:30:00.000Z', ride_date: '2026-01-15', notes: 'Window seat', seats: 3 })
      expect(typeof ride.id).toBe('number')
      expect(ride).toMatchObject({ pickup: 'Airport', fare: 12.5, paid: true, meta: { seats: 2 }, seats: 3, ride_date: '2026-01-15' })
      expect((await api.ride_request.list({ limit: 5 })).count).toBe(1)
      expect((await api.ride_request.get(ride.id)).pickup).toBe('Airport')
      const updated = await api.ride_request.update(ride.id, { paid: false, notes: 'Changed' })
      expect(updated).toMatchObject({ paid: false, notes: 'Changed', pickup: 'Airport' })
      await expect(api.ride_request.create({ fare: 'not-a-number' })).rejects.toMatchObject({ status: 400 })
      await expect(api.ride_request.create({ pickup: 'Late', __unexpected: true })).rejects.toMatchObject({ status: 400 })
      await expect(api.ride_request.create({ pickup: 'Bad', fare: 'oops' })).rejects.toMatchObject({ status: 400 })
      await expect(api.ride_request.update(ride.id, {})).rejects.toMatchObject({ status: 400 })
      expect(await api.ride_request.remove(ride.id)).toBeNull()
      await expect(api.ride_request.get(ride.id)).rejects.toMatchObject({ status: 404 })

      const driver = await api.driver.create({ email: 'driver@example.com', display_name: 'Sam' })
      expect(driver.display_name).toBe('Sam')
      await expect(api.driver.create({ email: 'driver@example.com' })).rejects.toMatchObject({ status: 409 })
      await expect(fetch(`${base}/api/ride_request?limit=0`)).resolves.toMatchObject({ status: 400 })
      await expect(fetch(`${base}/api/unknown`)).resolves.toMatchObject({ status: 404 })
      const options = await fetch(`${base}/api/health`, { method: 'OPTIONS' })
      expect(options.status).toBe(204)
      expect(options.headers.get('access-control-allow-origin')).toBe('*')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      db.close()
    }
  }, 20000)

  it('passes the generated node:test suite when executed by Node', async () => {
    const directory = makeTemp('nova-backend-suite-')
    const { files } = backend.generateBackendFiles(sampleSpec)
    for (const file of files) {
      const target = path.join(directory, file.path)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, file.content)
    }
    const { stdout } = await execFileAsync(process.execPath, ['--test', path.join(directory, 'backend', 'server.test.js')], { timeout: 30000 })
    expect(stdout).toMatch(/pass 3/)
    expect(stdout).toMatch(/fail 0/)
  }, 40000)
})
