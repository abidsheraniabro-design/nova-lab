const LIMITS = Object.freeze({
  maxEntities: 12,
  minEntities: 1,
  maxFieldsPerEntity: 40,
  maxTotalFields: 120,
  maxSpecBytes: 64 * 1024,
  maxGeneratedFileBytes: 512 * 1024,
  maxFiles: 10,
  maxNameLength: 40,
  maxLabelLength: 80,
  maxDescriptionLength: 400,
})

const FIELD_TYPES = Object.freeze({
  string: 'TEXT',
  text: 'TEXT',
  integer: 'INTEGER',
  number: 'REAL',
  boolean: 'INTEGER',
  datetime: 'TEXT',
  date: 'TEXT',
  json: 'TEXT',
})

const TYPE_ALIASES = Object.freeze({
  int: 'integer',
  float: 'number',
  double: 'number',
  decimal: 'number',
  bool: 'boolean',
  timestamp: 'datetime',
  varchar: 'string',
  str: 'string',
  object: 'json',
  array: 'json',
})

const RESERVED_COLUMNS = new Set(['id', 'created_at', 'updated_at'])
const RESERVED_TABLES = new Set(['health'])
const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9 _-]*$/
const GENERATED_PREFIX = 'backend/'

function sanitizeText(value, maxLength) {
  let text = ''
  for (const character of String(value ?? '')) {
    const code = character.charCodeAt(0)
    if (code > 31 && code !== 127) text += character
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

function toSnakeCase(value) {
  return String(value).trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
}

function toSlug(value, fallback = 'generated-backend') {
  const slug = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return slug || fallback
}

function normalizeBackendSpec(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Backend spec must be a JSON object.')
  let bytes
  try {
    bytes = Buffer.byteLength(JSON.stringify(raw))
  } catch {
    throw new Error('Backend spec must be JSON-serializable.')
  }
  if (bytes > LIMITS.maxSpecBytes) throw new Error('Backend spec exceeds the 64 KB limit.')
  if (!Array.isArray(raw.entities) || raw.entities.length < LIMITS.minEntities) throw new Error('Backend spec needs at least one entity.')
  if (raw.entities.length > LIMITS.maxEntities) throw new Error(`Backend spec supports at most ${LIMITS.maxEntities} entities.`)
  const tables = new Set()
  const entities = raw.entities.map((entity, index) => {
    if (!entity || typeof entity !== 'object' || Array.isArray(entity)) throw new Error(`Entity ${index + 1} is invalid.`)
    const rawName = typeof entity.name === 'string' ? entity.name.trim() : ''
    if (!rawName || rawName.length > LIMITS.maxNameLength || !NAME_PATTERN.test(rawName)) throw new Error(`Entity ${index + 1} needs a name starting with a letter using letters, digits, spaces, underscores, or hyphens (up to ${LIMITS.maxNameLength} characters).`)
    const table = toSnakeCase(rawName)
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(table)) throw new Error(`Entity "${rawName}" does not produce a valid table name.`)
    if (RESERVED_TABLES.has(table) || table.startsWith('sqlite_')) throw new Error(`Entity "${rawName}" uses a reserved table name.`)
    if (tables.has(table)) throw new Error(`Duplicate entity table name: ${table}.`)
    tables.add(table)
    if (!Array.isArray(entity.fields) || entity.fields.length < 1) throw new Error(`Entity "${rawName}" needs at least one field.`)
    if (entity.fields.length > LIMITS.maxFieldsPerEntity) throw new Error(`Entity "${rawName}" supports at most ${LIMITS.maxFieldsPerEntity} fields.`)
    const fieldNames = new Set()
    const fields = entity.fields.map((field, fieldIndex) => {
      if (!field || typeof field !== 'object' || Array.isArray(field)) throw new Error(`Field ${fieldIndex + 1} of "${rawName}" is invalid.`)
      const rawFieldName = typeof field.name === 'string' ? field.name.trim() : ''
      if (!rawFieldName || rawFieldName.length > LIMITS.maxNameLength || !NAME_PATTERN.test(rawFieldName)) throw new Error(`Field ${fieldIndex + 1} of "${rawName}" needs a name starting with a letter using letters, digits, spaces, underscores, or hyphens (up to ${LIMITS.maxNameLength} characters).`)
      const name = toSnakeCase(rawFieldName)
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) throw new Error(`Field "${rawFieldName}" of "${rawName}" does not produce a valid column name.`)
      if (RESERVED_COLUMNS.has(name)) throw new Error(`Field "${rawFieldName}" of "${rawName}" uses the reserved column name ${name}.`)
      if (fieldNames.has(name)) throw new Error(`Duplicate field "${name}" in "${rawName}".`)
      fieldNames.add(name)
      const rawType = typeof field.type === 'string' ? field.type.trim().toLowerCase() : ''
      const type = TYPE_ALIASES[rawType] || rawType
      if (!Object.hasOwn(FIELD_TYPES, type)) throw new Error(`Field "${rawFieldName}" of "${rawName}" uses unsupported type "${rawType}". Use one of: ${Object.keys(FIELD_TYPES).join(', ')}.`)
      return { name, type, required: Boolean(field.required), unique: Boolean(field.unique) }
    })
    return { name: sanitizeText(rawName, LIMITS.maxNameLength), table, fields }
  })
  const totalFields = entities.reduce((sum, entity) => sum + entity.fields.length, 0)
  if (totalFields > LIMITS.maxTotalFields) throw new Error(`Backend spec supports at most ${LIMITS.maxTotalFields} fields in total.`)
  return {
    name: sanitizeText(raw.name, LIMITS.maxLabelLength) || 'Generated Backend',
    description: sanitizeText(raw.description, LIMITS.maxDescriptionLength),
    entities,
  }
}

function parseBackendSpecAnswer(answer) {
  const text = String(answer ?? '')
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = fenced ? fenced[1] : text
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The AI response did not contain a backend JSON object.')
  let parsed
  try {
    parsed = JSON.parse(raw.slice(start, end + 1))
  } catch (error) {
    throw new Error(`The AI response was not valid JSON: ${error.message}`)
  }
  return normalizeBackendSpec(parsed)
}

function generateSchemaSql(spec) {
  const blocks = []
  for (const entity of spec.entities) {
    const lines = [`CREATE TABLE IF NOT EXISTS "${entity.table}" (`]
    lines.push('  "id" INTEGER PRIMARY KEY AUTOINCREMENT,')
    for (const field of entity.fields) {
      lines.push(`  "${field.name}" ${FIELD_TYPES[field.type]}${field.required ? ' NOT NULL' : ''},`)
    }
    lines.push("  \"created_at\" TEXT NOT NULL DEFAULT (datetime('now')),")
    lines.push("  \"updated_at\" TEXT NOT NULL DEFAULT (datetime('now'))")
    lines.push(');')
    for (const field of entity.fields.filter(item => item.unique)) {
      lines.push(`CREATE UNIQUE INDEX IF NOT EXISTS "ux_${entity.table}_${field.name}" ON "${entity.table}" ("${field.name}");`)
    }
    blocks.push(lines.join('\n'))
  }
  return `${blocks.join('\n\n')}\n`
}

function sampleValue(field, variant = 'create') {
  switch (field.type) {
    case 'string': return `${variant === 'update' ? 'Updated' : 'Sample'} ${field.name.replaceAll('_', ' ')}`
    case 'text': return `${variant === 'update' ? 'Updated text' : 'Sample text'} for ${field.name.replaceAll('_', ' ')}.`
    case 'integer': return variant === 'update' ? 2 : 1
    case 'number': return variant === 'update' ? 2.5 : 1.5
    case 'boolean': return variant !== 'update'
    case 'datetime': return variant === 'update' ? '2026-02-20T12:00:00.000Z' : '2026-01-15T10:30:00.000Z'
    case 'date': return variant === 'update' ? '2026-02-20' : '2026-01-15'
    case 'json': return variant === 'update' ? { updated: true } : { sample: true }
    default: return null
  }
}

function generateClientJs(spec) {
  const tables = spec.entities.map(entity => entity.table)
  return [
    'export function createApiClient(baseUrl = \'http://127.0.0.1:8787\', { fetchImpl = globalThis.fetch } = {}) {',
    "  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.')",
    "  const root = String(baseUrl).replace(/\\/+$/, '')",
    '  async function request(route, { method = \'GET\', body } = {}) {',
    '    const response = await fetchImpl(root + route, {',
    '      method,',
    '      headers: body === undefined ? undefined : { \'content-type\': \'application/json\' },',
    '      body: body === undefined ? undefined : JSON.stringify(body),',
    '    })',
    '    if (response.status === 204) return null',
    '    let payload = null',
    '    try { payload = await response.json() } catch {}',
    '    if (!response.ok) {',
    "      const message = payload && typeof payload.error === 'string' ? payload.error : 'Request failed with status ' + response.status",
    '      const error = new Error(message)',
    '      error.status = response.status',
    '      throw error',
    '    }',
    '    return payload',
    '  }',
    '  const client = {',
    '    health: () => request(\'/api/health\'),',
    '  }',
    `  const tables = ${JSON.stringify(tables)}`,
    '  for (const table of tables) {',
    '    const path = \'/api/\' + table',
    '    client[table] = {',
    '      list: (options = {}) => request(path + (options.limit ? \'?limit=\' + encodeURIComponent(options.limit) : \'\')),',
    '      get: id => request(path + \'/\' + encodeURIComponent(id)),',
    '      create: data => request(path, { method: \'POST\', body: data }),',
    '      update: (id, data) => request(path + \'/\' + encodeURIComponent(id), { method: \'PUT\', body: data }),',
    '      remove: id => request(path + \'/\' + encodeURIComponent(id), { method: \'DELETE\' }),',
    '    }',
    '  }',
    '  return client',
    '}',
    '',
  ].join('\n')
}

function generateServerJs(spec, schemaSql) {
  const metadata = spec.entities.map(entity => ({
    name: entity.name,
    table: entity.table,
    fields: entity.fields,
  }))
  return `import http from 'node:http'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const DEFAULT_DB_PATH = fileURLToPath(new URL('./data.sqlite', import.meta.url))
const BODY_LIMIT = 1024 * 1024
const MAX_LIMIT = 500
const SCHEMA = ${JSON.stringify(schemaSql)}
const ENTITIES = ${JSON.stringify(metadata, null, 2)}

export function openDatabase(dbPath = ':memory:') {
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(SCHEMA)
  return db
}

function findEntity(table) {
  return ENTITIES.find(entity => entity.table === table) || null
}

function convertValue(field, value) {
  switch (field.type) {
    case 'string':
      return typeof value === 'string' && value.length <= 10000 ? value : undefined
    case 'text':
      return typeof value === 'string' && value.length <= 200000 ? value : undefined
    case 'integer':
      return Number.isSafeInteger(value) ? value : undefined
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined
    case 'boolean':
      return typeof value === 'boolean' ? (value ? 1 : 0) : undefined
    case 'datetime':
      return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : undefined
    case 'date':
      return typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) ? value : undefined
    case 'json':
      try {
        const serialized = JSON.stringify(value)
        return serialized === undefined ? undefined : serialized
      } catch {
        return undefined
      }
    default:
      return undefined
  }
}

function coerceInput(entity, body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object.' }
  const allowed = new Set(entity.fields.map(field => field.name))
  const errors = []
  const values = {}
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) errors.push('Unknown field: ' + key)
  }
  for (const field of entity.fields) {
    const value = body[field.name]
    if (value === undefined) {
      if (!partial && field.required) errors.push('Missing required field: ' + field.name)
      continue
    }
    if (value === null) {
      if (field.required) errors.push('Field ' + field.name + ' cannot be null.')
      else values[field.name] = null
      continue
    }
    const converted = convertValue(field, value)
    if (converted === undefined) errors.push('Field ' + field.name + ' must be a valid ' + field.type + '.')
    else values[field.name] = converted
  }
  if (!partial && Object.keys(values).length === 0 && errors.length === 0) errors.push('Provide at least one field.')
  if (partial && Object.keys(body).length === 0) errors.push('Provide at least one field to update.')
  return errors.length ? { error: errors.join(' ') } : { values }
}

function decodeRow(entity, row) {
  if (!row) return null
  const result = Object.assign({}, row)
  for (const field of entity.fields) {
    if (!(field.name in result)) continue
    if (field.type === 'boolean') result[field.name] = result[field.name] === null ? null : Boolean(result[field.name])
    else if (field.type === 'json' && typeof result[field.name] === 'string') {
      try { result[field.name] = JSON.parse(result[field.name]) } catch {}
    }
  }
  return result
}

function sqliteErrorStatus(error) {
  const message = String(error && error.message || error)
  if (/UNIQUE constraint failed/i.test(message)) return { status: 409, message: 'A record with the same unique value already exists.' }
  if (/NOT NULL constraint failed/i.test(message)) return { status: 400, message: 'A required field was missing.' }
  return { status: 500, message: 'Database operation failed.' }
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type',
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    ...CORS_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    let failed = false
    const chunks = []
    req.on('data', chunk => {
      if (failed) return
      size += chunk.length
      if (size > BODY_LIMIT) {
        failed = true
        reject(Object.assign(new Error('Request body exceeds 1 MB.'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (failed) return
      if (!chunks.length) { resolve(null); return }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

export function createHandler(db) {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS)
        res.end()
        return
      }
      const segments = url.pathname.split('/').filter(Boolean).map(segment => {
        try { return decodeURIComponent(segment) } catch { return null }
      })
      if (segments.some(segment => segment === null)) {
        sendJson(res, 400, { error: 'Malformed URL path.' })
        return
      }
      if (segments.length === 2 && segments[0] === 'api' && segments[1] === 'health') {
        if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed.' }); return }
        sendJson(res, 200, { status: 'ok', entities: ENTITIES.map(entity => entity.table) })
        return
      }
      if (segments.length < 2 || segments[0] !== 'api') {
        sendJson(res, 404, { error: 'Not found.' })
        return
      }
      const entity = findEntity(segments[1])
      if (!entity) {
        sendJson(res, 404, { error: 'Unknown API resource.' })
        return
      }
      const table = '"' + entity.table + '"'
      if (segments.length === 2) {
        if (req.method === 'GET') {
          const rawLimit = url.searchParams.get('limit')
          let limit = 100
          if (rawLimit !== null) {
            if (!/^[1-9]\\d{0,3}$/.test(rawLimit) || Number(rawLimit) > MAX_LIMIT) {
              sendJson(res, 400, { error: 'limit must be an integer between 1 and ' + MAX_LIMIT + '.' })
              return
            }
            limit = Number(rawLimit)
          }
          const items = db.prepare('SELECT * FROM ' + table + ' ORDER BY "id" ASC LIMIT ?').all(limit).map(row => decodeRow(entity, row))
          sendJson(res, 200, { items, count: items.length })
          return
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const parsed = coerceInput(entity, body)
          if (parsed.error) { sendJson(res, 400, { error: parsed.error }); return }
          const names = Object.keys(parsed.values)
          const result = names.length
            ? db.prepare('INSERT INTO ' + table + ' (' + names.map(name => '"' + name + '"').join(', ') + ') VALUES (' + names.map(() => '?').join(', ') + ')').run(...names.map(name => parsed.values[name]))
            : db.prepare('INSERT INTO ' + table + ' DEFAULT VALUES').run()
          const created = db.prepare('SELECT * FROM ' + table + ' WHERE "id" = ?').get(Number(result.lastInsertRowid))
          sendJson(res, 201, decodeRow(entity, created))
          return
        }
        sendJson(res, 405, { error: 'Method not allowed.' })
        return
      }
      if (segments.length === 3) {
        if (!/^[1-9]\\d{0,15}$/.test(segments[2])) {
          sendJson(res, 400, { error: 'Invalid record id.' })
          return
        }
        const id = Number(segments[2])
        if (req.method === 'GET') {
          const row = db.prepare('SELECT * FROM ' + table + ' WHERE "id" = ?').get(id)
          if (!row) { sendJson(res, 404, { error: 'Record not found.' }); return }
          sendJson(res, 200, decodeRow(entity, row))
          return
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req)
          const parsed = coerceInput(entity, body, { partial: true })
          if (parsed.error) { sendJson(res, 400, { error: parsed.error }); return }
          const existing = db.prepare('SELECT "id" FROM ' + table + ' WHERE "id" = ?').get(id)
          if (!existing) { sendJson(res, 404, { error: 'Record not found.' }); return }
          const names = Object.keys(parsed.values)
          const assignments = names.map(name => '"' + name + '" = ?').concat(['"updated_at" = datetime(\\'now\\')']).join(', ')
          db.prepare('UPDATE ' + table + ' SET ' + assignments + ' WHERE "id" = ?').run(...names.map(name => parsed.values[name]), id)
          const updated = db.prepare('SELECT * FROM ' + table + ' WHERE "id" = ?').get(id)
          sendJson(res, 200, decodeRow(entity, updated))
          return
        }
        if (req.method === 'DELETE') {
          const result = db.prepare('DELETE FROM ' + table + ' WHERE "id" = ?').run(id)
          if (!Number(result.changes)) { sendJson(res, 404, { error: 'Record not found.' }); return }
          res.writeHead(204, CORS_HEADERS)
          res.end()
          return
        }
        sendJson(res, 405, { error: 'Method not allowed.' })
        return
      }
      sendJson(res, 404, { error: 'Not found.' })
    } catch (error) {
      if (error && error.status) { sendJson(res, error.status, { error: String(error.message || 'Request failed.') }); return }
      const mapped = sqliteErrorStatus(error)
      if (mapped.status === 409 || mapped.status === 400) { sendJson(res, mapped.status, { error: mapped.message }); return }
      sendJson(res, 500, { error: 'Internal server error.' })
    }
  }
}

export function createServer(db) {
  return http.createServer(createHandler(db))
}

export async function startServer({ port = Number(process.env.PORT) || 8787, host = process.env.HOST || '127.0.0.1', dbPath = process.env.DB_PATH || DEFAULT_DB_PATH } = {}) {
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = openDatabase(dbPath)
  const server = createServer(db)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const address = server.address()
  const actualPort = address && typeof address === 'object' ? address.port : port
  return { server, db, url: 'http://' + host + ':' + actualPort }
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
const modulePath = fileURLToPath(import.meta.url)
const isMain = Boolean(entryPath) && (process.platform === 'win32' ? entryPath.toLowerCase() === modulePath.toLowerCase() : entryPath === modulePath)
if (isMain) {
  const { url } = await startServer()
  console.log('NOVA LAB backend listening on ' + url)
}
`
}

function generateServerTestJs(spec) {
  const lines = [
    "import test from 'node:test'",
    "import assert from 'node:assert/strict'",
    "import { openDatabase, createServer } from './server.js'",
    "import { createApiClient } from './frontend-api.js'",
    '',
    "test('Generated backend CRUD endpoints', async (t) => {",
    "  const db = openDatabase(':memory:')",
    '  const server = createServer(db)',
    '  await new Promise((resolve, reject) => {',
    '    server.once(\'error\', reject)',
    "    server.listen(0, '127.0.0.1', resolve)",
    '  })',
    '  const { port } = server.address()',
    "  const api = createApiClient('http://127.0.0.1:' + port)",
    '  t.after(() => { server.close(); db.close() })',
    "  assert.equal((await api.health()).status, 'ok')",
  ]
  for (const entity of spec.entities) {
    const createData = Object.fromEntries(entity.fields.map(field => [field.name, sampleValue(field, 'create')]))
    const updateField = entity.fields[0]
    const updateData = { [updateField.name]: sampleValue(updateField, 'update') }
    lines.push(`  await t.test(${JSON.stringify(`${entity.table} CRUD`)}, async () => {`)
    lines.push(`    const created = await api${propertyAccess(entity.table)}.create(${JSON.stringify(createData)})`)
    lines.push("    assert.equal(typeof created.id, 'number')")
    for (const field of entity.fields) {
      lines.push(`    assert.deepEqual(created${propertyAccess(field.name)}, ${JSON.stringify(sampleValue(field, 'create'))})`)
    }
    lines.push(`    const listed = await api${propertyAccess(entity.table)}.list()`)
    lines.push('    assert.ok(listed.items.some(item => item.id === created.id))')
    lines.push(`    const fetched = await api${propertyAccess(entity.table)}.get(created.id)`)
    lines.push('    assert.equal(fetched.id, created.id)')
    lines.push(`    const updated = await api${propertyAccess(entity.table)}.update(created.id, ${JSON.stringify(updateData)})`)
    lines.push(`    assert.deepEqual(updated${propertyAccess(updateField.name)}, ${JSON.stringify(sampleValue(updateField, 'update'))})`)
    lines.push(`    await assert.rejects(() => api${propertyAccess(entity.table)}.create({ __unexpected: true }), error => error.status === 400)`)
    lines.push(`    await api${propertyAccess(entity.table)}.remove(created.id)`)
    lines.push(`    await assert.rejects(() => api${propertyAccess(entity.table)}.get(created.id), error => error.status === 404)`)
    lines.push('  })')
  }
  lines.push('})')
  lines.push('')
  return lines.join('\n')
}

function propertyAccess(name) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`
}

function generateReadme(spec) {
  const lines = [
    `# ${spec.name}`,
    '',
    spec.description || 'Generated local backend API for this project.',
    '',
    'This folder was generated by NOVA LAB Prompt to App. It is a small local REST API backed by SQLite through Node.js built-in `node:sqlite` (no npm dependencies, Node.js 22.13+ required).',
    '',
    '## Run',
    '',
    '```sh',
    'node server.js',
    'node --test',
    '```',
    '',
    'Environment variables: `PORT` (default `8787`), `HOST` (default `127.0.0.1`), `DB_PATH` (default `backend/data.sqlite` next to `server.js`).',
    '',
    '## Entities',
    '',
  ]
  for (const entity of spec.entities) {
    lines.push(`### ${entity.name} (\`${entity.table}\`)`)
    lines.push('')
    lines.push('| Field | Type | Required | Unique |')
    lines.push('| --- | --- | --- | --- |')
    for (const field of entity.fields) lines.push(`| \`${field.name}\` | ${field.type} | ${field.required ? 'yes' : 'no'} | ${field.unique ? 'yes' : 'no'} |`)
    lines.push('')
    lines.push(`Endpoints: \`GET /api/${entity.table}\`, \`POST /api/${entity.table}\`, \`GET /api/${entity.table}/:id\`, \`PUT /api/${entity.table}/:id\`, \`DELETE /api/${entity.table}/:id\`.`)
    lines.push('')
  }
  lines.push('## Notes')
  lines.push('')
  lines.push('- `GET /api/health` returns `{ status, entities }`.')
  lines.push('- List endpoints accept `?limit=1..500` (default 100) and return `{ items, count }`.')
  lines.push('- Every entity row has `id`, `created_at`, and `updated_at`.')
  lines.push('- `frontend-api.js` exports `createApiClient(baseUrl)` with `list`, `get`, `create`, `update`, and `remove` methods per entity.')
  lines.push('- CORS is open for local development and there is no authentication. Do not expose this server directly to untrusted networks.')
  lines.push('')
  return lines.join('\n')
}

function generateBackendFiles(rawSpec) {
  const spec = normalizeBackendSpec(rawSpec)
  const schemaSql = generateSchemaSql(spec)
  const slug = toSlug(spec.name)
  const files = [
    { path: 'backend/README.md', content: generateReadme(spec) },
    {
      path: 'backend/package.json',
      content: `${JSON.stringify({
        name: `${slug}-backend`,
        private: true,
        version: '0.1.0',
        description: `Generated local backend API: ${spec.name}`,
        type: 'module',
        scripts: { start: 'node server.js', test: 'node --test' },
        engines: { node: '>=22.13' },
      }, null, 2)}\n`,
    },
    { path: 'backend/backend-spec.json', content: `${JSON.stringify(spec, null, 2)}\n` },
    { path: 'backend/schema.sql', content: schemaSql },
    { path: 'backend/server.js', content: generateServerJs(spec, schemaSql) },
    { path: 'backend/frontend-api.js', content: generateClientJs(spec) },
    { path: 'backend/server.test.js', content: generateServerTestJs(spec) },
    { path: 'backend/.gitignore', content: 'data.sqlite\ndata.sqlite-*\nnode_modules/\n' },
  ]
  if (files.length > LIMITS.maxFiles) throw new Error('Generated backend exceeds the file count limit.')
  for (const file of files) {
    if (!file.path.startsWith(GENERATED_PREFIX) || file.path.includes('..') || file.path.includes('\\') || file.path.startsWith('/')) throw new Error('Generated backend path is invalid.')
    const bytes = Buffer.byteLength(file.content)
    if (bytes > LIMITS.maxGeneratedFileBytes) throw new Error(`Generated file ${file.path} exceeds the 512 KB limit.`)
    file.bytes = bytes
  }
  return { spec, files }
}

module.exports = {
  LIMITS,
  FIELD_TYPES,
  RESERVED_COLUMNS,
  GENERATED_PREFIX,
  toSnakeCase,
  toSlug,
  normalizeBackendSpec,
  parseBackendSpecAnswer,
  generateSchemaSql,
  sampleValue,
  generateBackendFiles,
}
