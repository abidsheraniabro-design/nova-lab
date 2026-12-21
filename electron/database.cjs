function initializeSchema(database) {
  database.run('PRAGMA foreign_keys=ON')
  database.run('CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_opened_at TEXT)')
  database.run('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  database.run('CREATE TABLE IF NOT EXISTS project_settings (project_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(project_id,key), FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE)')
  database.run('CREATE TABLE IF NOT EXISTS terminal_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT "", created_at TEXT NOT NULL)')
}
module.exports={initializeSchema}
