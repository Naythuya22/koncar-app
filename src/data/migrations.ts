/**
 * Ordered schema migrations, tracked with PRAGMA user_version.
 * A fresh database starts at version 0; runMigrations applies every pending
 * migration in order and stamps user_version after each one. Future schema
 * changes = append a new entry here; never edit an already-shipped one.
 *
 * The runner depends only on the minimal MigrationDb surface below (no
 * SQLite-specific types), so it is unit-testable in plain node.
 */

export interface MigrationDb {
  getUserVersion(): Promise<number>;
  setUserVersion(version: number): Promise<void>;
  exec(sql: string): Promise<void>;
}

export interface Migration {
  version: number;
  sql: string;
}

const MIGRATION_V1_SQL = `
  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    driver_name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    income_up INTEGER NOT NULL DEFAULT 0,
    income_down INTEGER NOT NULL DEFAULT 0,
    home_extra INTEGER NOT NULL DEFAULT 0,
    home_extra_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    type TEXT NOT NULL,
    leg TEXT NOT NULL,
    amount INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses(trip_id);
`;

/**
 * v2 (Step 4): driver cash movements. Purely additive — one new table plus
 * its index; trips/expenses are not touched, so a v1 database (including the
 * owner's phone with real data) migrates with every existing row intact.
 */
const MIGRATION_V2_SQL = `
  CREATE TABLE IF NOT EXISTS cash_movements (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cash_movements_trip ON cash_movements(trip_id);
`;

/**
 * v3 (Step 6): notes. Two additive changes:
 *   - trips gains a general free-text `note` column. ADD COLUMN with a
 *     constant DEFAULT '' is metadata-only in SQLite — every existing row
 *     reads back note = '' and no row is rewritten or lost.
 *   - a new standalone `notes` table for the မှတ်စု tab (free memos,
 *     unrelated to trips/money).
 * Nothing is dropped, deleted or updated.
 */
const MIGRATION_V3_SQL = `
  ALTER TABLE trips ADD COLUMN note TEXT NOT NULL DEFAULT '';
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, sql: MIGRATION_V1_SQL },
  { version: 2, sql: MIGRATION_V2_SQL },
  { version: 3, sql: MIGRATION_V3_SQL },
];

export const CURRENT_SCHEMA_VERSION =
  MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

/**
 * Applies pending migrations in ascending order. Returns the resulting
 * schema version. Idempotent: a database already at the current version is
 * left untouched.
 */
export async function runMigrations(
  db: MigrationDb,
  migrations: Migration[] = MIGRATIONS,
): Promise<number> {
  let version = await db.getUserVersion();
  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  for (const migration of ordered) {
    if (migration.version > version) {
      await db.exec(migration.sql);
      await db.setUserVersion(migration.version);
      version = migration.version;
    }
  }
  return version;
}
