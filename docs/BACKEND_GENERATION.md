# Prompt-to-App backend generation

NOVA LAB v0.5.0 adds a backend plan and export card to the **Prompt to App** tab. It asks the selected Phase 3 agent for a small JSON data model based on the same prompt used for screen generation, validates that model in the main process, and deterministically generates a local REST API backed by SQLite.

NOVA LAB does not install dependencies for the generated backend: the files use only Node.js built-ins (`node:http`, `node:sqlite`, `node:test`) and require Node.js 22.13 or newer.

## Flow

1. Enter a prompt in the Prompt to App card and select a configured agent, as for screen generation.
2. Click **Generate backend plan**. The agent receives a strict JSON instruction and returns a structure like:

   ```json
   {
     "name": "Ride API",
     "description": "Ride booking backend",
     "entities": [
       {
         "name": "Ride Request",
         "fields": [
           { "name": "pickup", "type": "string", "required": true },
           { "name": "fare", "type": "number" },
           { "name": "paid", "type": "boolean" },
           { "name": "scheduledFor", "type": "datetime" }
         ]
       }
     ]
   }
   ```

3. The renderer sends the raw answer to `builder:backend:preview`. The main process extracts and parses the JSON, normalizes it, and returns the canonical spec plus the full generated file contents. **Preview does not write anything.**
4. Review each generated file in the tab.
5. Click **Write backend files…**. The renderer sends only the normalized spec to `builder:backend:export`; the main process re-validates the spec, regenerates every file itself, and shows a native cancel-default dialog listing every file and the target folder.
6. After approval, files are written under the selected project's `backend/` folder through temporary files and renames. Existing files are backed up first, and `approved_backend_generation` is recorded in `ai_execution_logs`.

## Spec validation

`electron/backend-services.cjs` enforces:

- 1–12 entities, at least 1 field per entity, at most 40 fields per entity, and 120 fields in total.
- Entity and field names must start with a letter and use letters, digits, spaces, underscores, or hyphens (up to 40 characters), normalized to lowercase snake_case identifiers. Names that do not yield `[a-z][a-z0-9_]{0,39}` are rejected.
- Reserved auto columns `id`, `created_at`, and `updated_at` are rejected as field names. The reserved table name `health` and `sqlite_*` names are rejected as entity names. Duplicate entity or field names after normalization are rejected.
- Supported field types and aliases:
  - `string`, `varchar`, `str` → `TEXT`
  - `text` → `TEXT`
  - `integer`, `int` → `INTEGER`
  - `number`, `float`, `double`, `decimal` → `REAL`
  - `boolean`, `bool` → `INTEGER` (0/1, surfaced as JSON booleans)
  - `datetime`, `timestamp` → `TEXT`
  - `date` → `TEXT`
  - `json`, `object`, `array` → `TEXT` (JSON-serialized)
- Specs are limited to 64 KB and generated files to 512 KB each.

Every generated table automatically includes `id INTEGER PRIMARY KEY AUTOINCREMENT`, `created_at`, and `updated_at`. Unique fields receive a unique index. Delete and update requests for missing ids return 404, duplicate unique values return 409, and invalid bodies or unknown fields return 400.

## Generated files

All files are fixed paths under `backend/`:

| File | Purpose |
| --- | --- |
| `README.md` | Entity/field summary, run and test commands, endpoint notes. |
| `package.json` | `type: module`, Node.js `>=22.13`, `start` and `test` scripts, no dependencies. |
| `backend-spec.json` | Canonical normalized spec. |
| `schema.sql` | `CREATE TABLE`/`CREATE UNIQUE INDEX` statements used by the server. |
| `server.js` | Node HTTP + `node:sqlite` server exporting `openDatabase`, `createHandler`, `createServer`, and `startServer`. |
| `frontend-api.js` | `createApiClient(baseUrl, { fetchImpl })` with `health` and per-entity `list/get/create/update/remove` helpers. |
| `server.test.js` | `node:test` suite exercising health and CRUD for every entity. |
| `.gitignore` | Ignores `data.sqlite`, `data.sqlite-*`, and `node_modules/`. |

## Running and testing the generated backend

From the project folder:

```sh
node backend/server.js
node --test backend/server.test.js
```

Environment variables:

- `PORT` — listen port, default `8787`.
- `HOST` — listen host, default `127.0.0.1`.
- `DB_PATH` — SQLite file path, default `data.sqlite` next to `server.js`. `:memory:` is supported.

Endpoints for each entity (table slug shown as `<entity>`):

- `GET /api/health` → `{ "status": "ok", "entities": [...] }`
- `GET /api/<entity>?limit=N` → `{ "items": [...], "count": n }` (default 100, max 500)
- `POST /api/<entity>` → created row (201)
- `GET /api/<entity>/:id` → row or 404
- `PUT /api/<entity>/:id` → updated row (partial updates allowed; at least one field required)
- `DELETE /api/<entity>/:id` → 204 or 404

```js
import { createApiClient } from './backend/frontend-api.js'

const api = createApiClient('http://127.0.0.1:8787')
const created = await api.ride_request.create({ pickup: 'Airport', fare: 12.5, paid: true })
```

## Security notes and limits

- All SQL values use bound parameters. Table and column identifiers come only from the validated spec in the main process; renderer-supplied generated content is ignored during export.
- Request bodies are capped at 1 MiB and must be JSON objects containing only known fields with correctly typed values.
- The generated backend has **no authentication**, uses open CORS (`*`) for local development, and should not be exposed to untrusted networks. Bind it to loopback or add authentication before sharing it.
- The generator supports entity CRUD only. Relationships/foreign keys, migrations, pagination cursors, file uploads, authentication, background jobs, and deployment are not generated. Screen generation and backend generation are separate actions; screen buttons do not call the generated API automatically.
- Generated files live only under the selected project's `backend/` folder. The export refuses symlinked backend folders that resolve outside the project and rejects non-file targets. Automated coverage runs the generated server, client, and test suite against real SQLite on the host; Electron GUI click-through and live provider output require user-side verification.
