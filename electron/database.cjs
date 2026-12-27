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
const MIGRATION_3 = [
  'CREATE TABLE IF NOT EXISTS hardware_monitor_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS hardware_permission_settings (metric TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS hardware_usage_history (id TEXT PRIMARY KEY, captured_at TEXT NOT NULL, cpu_percent REAL, ram_used_bytes INTEGER, ram_total_bytes INTEGER, disk_used_bytes INTEGER, disk_total_bytes INTEGER, gpu_name TEXT, gpu_percent REAL, vram_used_bytes INTEGER, vram_total_bytes INTEGER)',
  'CREATE INDEX IF NOT EXISTS idx_hardware_history_captured ON hardware_usage_history(captured_at DESC)',
  'CREATE TABLE IF NOT EXISTS linux_environments (id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT, state TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS linux_terminal_sessions (id TEXT PRIMARY KEY, project_id TEXT, distro TEXT NOT NULL, shell TEXT NOT NULL, cwd TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS linux_command_history (id TEXT PRIMARY KEY, session_id TEXT, distro TEXT NOT NULL, cwd TEXT NOT NULL, command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS idx_linux_history_created ON linux_command_history(created_at DESC)',
  'CREATE TABLE IF NOT EXISTS linux_package_history (id TEXT PRIMARY KEY, distro TEXT NOT NULL, manager TEXT NOT NULL, operation TEXT NOT NULL, command TEXT NOT NULL, status TEXT NOT NULL, output TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS android_devices (serial TEXT PRIMARY KEY, model TEXT, android_version TEXT, resolution TEXT, state TEXT NOT NULL, last_seen_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS android_build_history (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, variant TEXT NOT NULL, status TEXT NOT NULL, command TEXT NOT NULL, output_path TEXT, output TEXT NOT NULL DEFAULT "", duration_ms INTEGER, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_android_builds_project_created ON android_build_history(project_id,created_at DESC)',
  'CREATE TABLE IF NOT EXISTS visual_builder_projects (project_id TEXT PRIMARY KEY, framework TEXT NOT NULL DEFAULT "react", active_screen_id TEXT, updated_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS visual_builder_screens (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, width INTEGER NOT NULL DEFAULT 390, height INTEGER NOT NULL DEFAULT 844, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS visual_builder_components (id TEXT PRIMARY KEY, screen_id TEXT NOT NULL, parent_id TEXT, component_type TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, props_json TEXT NOT NULL DEFAULT "{}", FOREIGN KEY(screen_id) REFERENCES visual_builder_screens(id) ON DELETE CASCADE, FOREIGN KEY(parent_id) REFERENCES visual_builder_components(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_visual_components_screen_order ON visual_builder_components(screen_id,position)',
  'CREATE TABLE IF NOT EXISTS preview_sessions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, command TEXT NOT NULL, url TEXT, status TEXT NOT NULL, output TEXT NOT NULL DEFAULT "", started_at TEXT NOT NULL, stopped_at TEXT, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS environment_installations (id TEXT PRIMARY KEY, name TEXT NOT NULL, component_type TEXT NOT NULL, version TEXT, install_path TEXT, status TEXT NOT NULL, source TEXT, checked_at TEXT NOT NULL)',
]
const MIGRATION_4 = [
  'ALTER TABLE terminal_logs ADD COLUMN session_id TEXT',
  'CREATE TABLE IF NOT EXISTS terminal_sessions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, profile TEXT NOT NULL, distro TEXT NOT NULL DEFAULT "", cwd TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_terminal_sessions_project_recent ON terminal_sessions(project_id,last_used_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_terminal_logs_session_recent ON terminal_logs(session_id,created_at DESC)',
]
const MIGRATION_5 = [
  'ALTER TABLE visual_builder_screens ADD COLUMN background TEXT NOT NULL DEFAULT "#ffffff"',
]
const MIGRATION_6 = [
  'ALTER TABLE ai_agent_profiles ADD COLUMN capacity INTEGER NOT NULL DEFAULT 1',
  'CREATE TABLE IF NOT EXISTS ai_team_runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, leader_agent_id TEXT NOT NULL, request TEXT NOT NULL, summary TEXT NOT NULL DEFAULT "", auto_approve INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT "", worker_count INTEGER NOT NULL DEFAULT 0, total_capacity INTEGER NOT NULL DEFAULT 0, planned_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, completed_at TEXT, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE TABLE IF NOT EXISTS ai_team_items (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, position INTEGER NOT NULL, worker_agent_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT "queued", approval_state TEXT NOT NULL DEFAULT "pending", auto_approved INTEGER NOT NULL DEFAULT 0, output TEXT NOT NULL DEFAULT "", error TEXT NOT NULL DEFAULT "", started_at TEXT, completed_at TEXT, decided_at TEXT, FOREIGN KEY(run_id) REFERENCES ai_team_runs(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_ai_team_runs_project_created ON ai_team_runs(project_id,created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ai_team_items_run_position ON ai_team_items(run_id,position)',
]
const MIGRATION_7 = [
  'ALTER TABLE ai_team_runs ADD COLUMN workspace_mode TEXT NOT NULL DEFAULT "none"',
  'ALTER TABLE ai_team_runs ADD COLUMN workspace_root TEXT NOT NULL DEFAULT ""',
  'ALTER TABLE ai_team_runs ADD COLUMN workspace_status TEXT NOT NULL DEFAULT ""',
  'ALTER TABLE ai_team_items ADD COLUMN changed_file_count INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE ai_team_items ADD COLUMN changed_files_note TEXT NOT NULL DEFAULT ""',
  'ALTER TABLE ai_team_items ADD COLUMN applied_at TEXT',
  'CREATE TABLE IF NOT EXISTS ai_team_item_files (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, path TEXT NOT NULL, status TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, truncated INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL DEFAULT "", diff_text TEXT NOT NULL DEFAULT "", FOREIGN KEY(item_id) REFERENCES ai_team_items(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_ai_team_item_files_item ON ai_team_item_files(item_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_team_item_files_path ON ai_team_item_files(item_id,path)',
]
const MIGRATION_8 = [
  'ALTER TABLE visual_builder_projects ADD COLUMN breakpoints_json TEXT NOT NULL DEFAULT \'[{"id":"mobile","name":"Mobile","width":390},{"id":"tablet","name":"Tablet","width":768},{"id":"desktop","name":"Desktop","width":1024}]\'',
  'ALTER TABLE visual_builder_screens ADD COLUMN position INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE visual_builder_components ADD COLUMN responsive_json TEXT NOT NULL DEFAULT "{}"',
  'CREATE TABLE IF NOT EXISTS visual_builder_definitions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT "", tree_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_visual_builder_definitions_name ON visual_builder_definitions(project_id,name)',
  'CREATE INDEX IF NOT EXISTS idx_visual_builder_definitions_project ON visual_builder_definitions(project_id,updated_at DESC)',
]
const MIGRATION_9 = [
  'CREATE TABLE IF NOT EXISTS android_signing_history (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, source_apk TEXT NOT NULL, signed_apk TEXT, alias TEXT NOT NULL, keystore_name TEXT NOT NULL, status TEXT NOT NULL, command TEXT NOT NULL, output TEXT NOT NULL DEFAULT "", verified INTEGER NOT NULL DEFAULT 0, cert_sha256 TEXT, duration_ms INTEGER, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_android_signing_project_created ON android_signing_history(project_id,created_at DESC)',
]
const MIGRATION_10 = [
  'ALTER TABLE ai_conversations ADD COLUMN permission_mode TEXT NOT NULL DEFAULT ""',
  'ALTER TABLE ai_messages ADD COLUMN meta_json TEXT NOT NULL DEFAULT "{}"',
  'CREATE TABLE IF NOT EXISTS provider_auth (provider_type TEXT PRIMARY KEY, access_token_enc TEXT, refresh_token_enc TEXT, token_type TEXT NOT NULL DEFAULT "Bearer", scope TEXT NOT NULL DEFAULT "", expires_at TEXT, account TEXT NOT NULL DEFAULT "", status TEXT NOT NULL DEFAULT "signed_in", status_message TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS agent_approvals (id TEXT PRIMARY KEY, project_id TEXT, conversation_id TEXT, task_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT "", target TEXT NOT NULL DEFAULT "", preview TEXT NOT NULL DEFAULT "", status TEXT NOT NULL DEFAULT "pending", decision TEXT, created_at TEXT NOT NULL, resolved_at TEXT)',
  'CREATE INDEX IF NOT EXISTS idx_agent_approvals_conversation ON agent_approvals(conversation_id,created_at DESC)',
  'CREATE TABLE IF NOT EXISTS audit_log (id TEXT PRIMARY KEY, project_id TEXT, conversation_id TEXT, task_id TEXT, action_type TEXT NOT NULL, target TEXT NOT NULL DEFAULT "", detail TEXT NOT NULL DEFAULT "", decision TEXT NOT NULL DEFAULT "allowed", created_at TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS idx_audit_log_project_created ON audit_log(project_id,created_at DESC)',
  'CREATE TABLE IF NOT EXISTS task_snapshots (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, conversation_id TEXT, task_id TEXT, method TEXT NOT NULL, ref TEXT, commit_sha TEXT, dirty INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)',
  'CREATE INDEX IF NOT EXISTS idx_task_snapshots_project_created ON task_snapshots(project_id,created_at DESC)',
]
function initializeSchema(database) {
  database.run('PRAGMA foreign_keys=ON')
  database.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied=database.exec('SELECT version FROM schema_migrations')
  const versions=new Set(applied[0]?.values.map(row=>Number(row[0]))||[])
  const apply=(version,statements)=>{if(versions.has(version))return;database.run('BEGIN IMMEDIATE');try{for(const statement of statements)database.run(statement);database.run('INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)',[version,new Date().toISOString()]);database.run('COMMIT')}catch(error){database.run('ROLLBACK');throw error}}
  apply(1,MIGRATION_1)
  apply(2,MIGRATION_2)
  apply(3,MIGRATION_3)
  apply(4,MIGRATION_4)
  apply(5,MIGRATION_5)
  apply(6,MIGRATION_6)
  apply(7,MIGRATION_7)
  apply(8,MIGRATION_8)
  apply(9,MIGRATION_9)
  apply(10,MIGRATION_10)
}
module.exports={initializeSchema}
