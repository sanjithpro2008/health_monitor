import type Database from 'better-sqlite3';

const USERS_TABLE = `
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  full_name      TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('clinic','ambulance','hospital','admin','doctor')),
  organization   TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL,
  last_login_at  TEXT
)`;

const COLUMNS = 'id, username, password_hash, full_name, role, organization, is_active, created_at, last_login_at';

/** Safe to run on every start. Existing rows are preserved. */
export function migrateDoctor(db: Database.Database): void {
  const users = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`).get() as { sql: string };
  if (!users.sql.includes("'doctor'")) {
    // SQLite cannot alter a CHECK constraint, so the table is rebuilt once, inside a transaction.
    db.transaction(() => {
      db.exec('ALTER TABLE users RENAME TO users_old');
      db.exec(USERS_TABLE);
      db.exec(`INSERT INTO users (${COLUMNS}) SELECT ${COLUMNS} FROM users_old`);
      db.exec('DROP TABLE users_old');
    })();
  }

  const alertColumns = db.prepare('PRAGMA table_info(alerts)').all() as Array<{ name: string }>;
  if (!alertColumns.some((c) => c.name === 'severity')) {
    db.exec(`ALTER TABLE alerts ADD COLUMN severity TEXT NOT NULL DEFAULT 'warning'`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS doctor_assignments (
      patient_id  TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id   TEXT NOT NULL,
      assigned_by TEXT,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (patient_id, doctor_id)
    );
    CREATE TABLE IF NOT EXISTS consultations (
      id             TEXT PRIMARY KEY,
      patient_id     TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      doctor_id      TEXT NOT NULL,
      queue_token_id TEXT,
      symptoms       TEXT,
      observations   TEXT,
      diagnosis      TEXT,
      treatment      TEXT,
      status         TEXT NOT NULL CHECK (status IN ('consulting','completed')),
      created_at     TEXT NOT NULL,
      updated_at     TEXT NOT NULL
    );
  `);
}
