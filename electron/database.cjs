const MIGRATION_1 = [
  'CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_opened_at TEXT)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS project_settings (project_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(project_id,key), FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS terminal_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL)',
]
const MIGRATION_2 = [
  'CREATE TABLE IF NOT EXISTS ai_providers (id TEXT PRIMARY KEY, provider_type TEXT NOT NULL, name TEXT NOT NULL, endpoint TEXT NOT NULL DEFAULT "", model TEXT NOT NULL DEFAULT "", enabled INTEGER NOT NULL DEFAULT 1, priority INTEGER NOT NULL DEFAULT 100, timeout_ms INTEGER NOT NULL DEFAULT 120000, retry_limit INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT "not_connected", status_message TEXT NOT NULL DEFAULT "", credential_enc TEXT, last_tested_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS ai_agent_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, provider_id TEXT, model TEXT NOT NULL DEFAULT "", enabled INTEGER NOT NULL DEFAULT 1, instructions TEXT NOT NULL DEFAULT "", max_context_chars INTEGER NOT NULL DEFAULT 40000, FOREIGN KEY(provider_id) REFERENCES ai_providers(id) ON DELETE SET NULL)',
  'CREATE TABLE IF NOT EXISTS ai_conversations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, agent_id TEXT, role TEXT NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL DEFAULT "completed", created_at TEXT NOT NULL, FOREIGN KEY(conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, conversation_id TEXT, description TEXT NOT NULL, assigned_agent_id TEXT, priority INTEGER NOT NULL DEFAULT 50, status TEXT NOT NULL, output TEXT NOT NULL DEFAULT "", error TEXT NOT NULL DEFAULT "", changed_files TEXT NOT NULL DEFAULT "[]", approval_state TEXT NOT NULL DEFAULT "not_required", started_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_task_events (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, event_type TEXT NOT NULL, detail TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL, FOREIGN KEY(task_id) REFERENCES ai_tasks(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS project_memory (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_approvals (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, task_id TEXT, action_type TEXT NOT NULL, target TEXT NOT NULL, preview TEXT NOT NULL, risk_level TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_execution_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, task_id TEXT, agent_id TEXT, action_type TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS provider_settings (provider_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(provider_id,key), FOREIGN KEY(provider_id) REFERENCES ai_providers(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_ai_conversations_project_updated ON ai_conversations(project_id,updated_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation_created ON ai_messages(conversation_id,created_at)',
  'CREATE INDEX IF NOT EXISTS idx_ai_tasks_project_created ON ai_tasks(project_id,created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ai_task_events_task_created ON ai_task_events(task_id,created_at)',
  'CREATE INDEX IF NOT EXISTS idx_ai_memory_project_updated ON project_memory(project_id,updated_at DESC)',
]
function initializeSchema(database) {
  database.run('PRAGMA foreign_keys=ON')
  database.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied=database.exec('SELECT version FROM schema_migrations')
  const versions=new Set(applied[0]?.values.map(row=>Number(row[0]))||[])
  const apply=(version,statements)=>{if(versions.has(version))return;database.run('BEGIN IMMEDIATE');try{for(const statement of statements)database.run(statement);database.run('INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)',[version,new Date().toISOString()]);database.run('COMMIT')}catch(error){database.run('ROLLBACK');throw error}}
  apply(1,MIGRATION_1)
  apply(2,MIGRATION_2)
}
module.exports={initializeSchema}
