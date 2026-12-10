import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  runMigrations,
  type MigrationDb,
} from '../migrations';

/** Fake MigrationDb that records executed SQL and simulates user_version. */
class FakeMigrationDb implements MigrationDb {
  version = 0;
  executedSql: string[] = [];

  async getUserVersion(): Promise<number> {
    return this.version;
  }

  async setUserVersion(version: number): Promise<void> {
    this.version = version;
  }

  async exec(sql: string): Promise<void> {
    this.executedSql.push(sql);
  }
}

describe('runMigrations', () => {
  it('brings a fresh database (version 0) to the current version', async () => {
    const db = new FakeMigrationDb();
    const result = await runMigrations(db);
    expect(result).toBe(3);
    expect(db.version).toBe(3);
    expect(CURRENT_SCHEMA_VERSION).toBe(3);
    expect(db.executedSql).toHaveLength(MIGRATIONS.length);
    expect(db.executedSql[0]).toContain('CREATE TABLE IF NOT EXISTS trips');
    expect(db.executedSql[0]).toContain('CREATE TABLE IF NOT EXISTS expenses');
    expect(db.executedSql[1]).toContain(
      'CREATE TABLE IF NOT EXISTS cash_movements',
    );
    expect(db.executedSql[2]).toContain('ALTER TABLE trips ADD COLUMN note');
    expect(db.executedSql[2]).toContain('CREATE TABLE IF NOT EXISTS notes');
  });

  it('is idempotent: a database already at the current version is untouched', async () => {
    const db = new FakeMigrationDb();
    await runMigrations(db);
    const afterFirst = db.executedSql.length;
    const result = await runMigrations(db);
    expect(result).toBe(3);
    expect(db.executedSql).toHaveLength(afterFirst);
  });

  it('applies only pending migrations, in ascending order', async () => {
    const db = new FakeMigrationDb();
    db.version = 1;
    const synthetic = [
      { version: 1, sql: 'ONE' },
      { version: 3, sql: 'THREE' },
      { version: 2, sql: 'TWO' },
    ];
    const result = await runMigrations(db, synthetic);
    expect(result).toBe(3);
    expect(db.executedSql).toEqual(['TWO', 'THREE']);
    expect(db.version).toBe(3);
  });
});

/**
 * A MigrationDb that actually simulates tables and rows: exec() registers
 * each `CREATE TABLE IF NOT EXISTS <name>` (creating the table only when
 * absent — existing rows are never touched, mirroring SQLite semantics)
 * and applies `ALTER TABLE <name> ADD COLUMN <col> ... DEFAULT '<value>'`
 * by stamping the default onto every existing row, exactly as SQLite does.
 * This lets the migration tests prove the owner's real rows survive.
 */
class SimMigrationDb implements MigrationDb {
  version = 0;
  tables = new Map<string, Record<string, unknown>[]>();
  executedSql: string[] = [];

  async getUserVersion(): Promise<number> {
    return this.version;
  }

  async setUserVersion(version: number): Promise<void> {
    this.version = version;
  }

  async exec(sql: string): Promise<void> {
    this.executedSql.push(sql);
    for (const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)) {
      if (!this.tables.has(match[1])) {
        this.tables.set(match[1], []);
      }
    }
    for (const match of sql.matchAll(
      /ALTER TABLE (\w+) ADD COLUMN (\w+)[^;]*DEFAULT '([^']*)'/g,
    )) {
      const rows = this.tables.get(match[1]);
      if (rows) {
        for (const row of rows) {
          row[match[2]] = match[3];
        }
      }
    }
  }

  insertRow(table: string, row: Record<string, unknown>): void {
    const rows = this.tables.get(table);
    if (!rows) {
      throw new Error(`no such table: ${table}`);
    }
    rows.push(row);
  }
}

describe('migration v1 -> v2 safety (owner phone data)', () => {
  it('migrates a v1-shaped database to v2 with every existing row intact, then to v3 with note defaulted', async () => {
    const db = new SimMigrationDb();
    // Bring the sim DB to v1 exactly as the shipped 0.1.0 app left it.
    const v1Only = MIGRATIONS.filter((m) => m.version === 1);
    await runMigrations(db, v1Only);
    expect(db.version).toBe(1);
    expect(db.tables.has('cash_movements')).toBe(false);

    // Real-shaped v1 rows, as on the owner's phone.
    db.insertRow('trips', {
      id: 'trip-1',
      name: 'MDY',
      driver_name: 'KMN',
      start_date: '2026-12-09',
      status: 'active',
      income_up: 0,
      income_down: 0,
      home_extra: 0,
      home_extra_note: '',
      created_at: '2026-12-09T02:00:00.000Z',
      updated_at: '2026-12-09T02:00:00.000Z',
    });
    db.insertRow('expenses', {
      id: 'exp-1',
      trip_id: 'trip-1',
      date: '2026-12-09',
      time: '09:15',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
      note: 'diesel',
      created_at: '2026-12-09T02:15:00.000Z',
      updated_at: '2026-12-09T02:15:00.000Z',
    });
    const rowsBefore = JSON.stringify({
      trips: db.tables.get('trips'),
      expenses: db.tables.get('expenses'),
    });
    const sqlBefore = db.executedSql.length;

    // v1 -> v2 step: only the v2 batch runs, rows byte-for-byte intact.
    const upToV2 = MIGRATIONS.filter((m) => m.version <= 2);
    const resultV2 = await runMigrations(db, upToV2);
    expect(resultV2).toBe(2);
    expect(db.version).toBe(2);
    expect(db.executedSql).toHaveLength(sqlBefore + 1);
    expect(db.executedSql[sqlBefore]).toContain('cash_movements');
    expect(db.tables.get('cash_movements')).toEqual([]);
    expect(
      JSON.stringify({
        trips: db.tables.get('trips'),
        expenses: db.tables.get('expenses'),
      }),
    ).toBe(rowsBefore);

    // v2 -> v3 step (what the 0.4.0 app does on the owner's phone): the
    // trip row survives with every original field unchanged and gains
    // note = ''; the notes table appears, empty.
    const result = await runMigrations(db);
    expect(result).toBe(3);
    expect(db.version).toBe(3);
    const tripRow = db.tables.get('trips')?.[0];
    expect(tripRow).toEqual({
      id: 'trip-1',
      name: 'MDY',
      driver_name: 'KMN',
      start_date: '2026-12-09',
      status: 'active',
      income_up: 0,
      income_down: 0,
      home_extra: 0,
      home_extra_note: '',
      created_at: '2026-12-09T02:00:00.000Z',
      updated_at: '2026-12-09T02:00:00.000Z',
      note: '',
    });
    expect(db.tables.get('expenses')).toEqual([
      {
        id: 'exp-1',
        trip_id: 'trip-1',
        date: '2026-12-09',
        time: '09:15',
        type: 'fuel',
        leg: 'up',
        amount: 85000,
        note: 'diesel',
        created_at: '2026-12-09T02:15:00.000Z',
        updated_at: '2026-12-09T02:15:00.000Z',
      },
    ]);
    expect(db.tables.get('notes')).toEqual([]);
  });

  it('v3 migration SQL adds the trip note column and the notes table, with no DROP / DELETE', () => {
    const v3 = MIGRATIONS.find((m) => m.version === 3);
    expect(v3).toBeDefined();
    expect(v3?.sql).toContain('ALTER TABLE trips ADD COLUMN note');
    expect(v3?.sql).toContain('CREATE TABLE IF NOT EXISTS notes');
    expect(v3?.sql).not.toMatch(/DROP\s+TABLE/i);
    expect(v3?.sql).not.toMatch(/DELETE\s+FROM/i);
  });

  it('v2 migration SQL is purely additive: no DROP / DELETE / ALTER', () => {
    const v2 = MIGRATIONS.find((m) => m.version === 2);
    expect(v2).toBeDefined();
    expect(v2?.sql).toContain('CREATE TABLE IF NOT EXISTS cash_movements');
    expect(v2?.sql).not.toMatch(/DROP\s+TABLE/i);
    expect(v2?.sql).not.toMatch(/DELETE\s+FROM/i);
    expect(v2?.sql).not.toMatch(/ALTER\s+TABLE/i);
    expect(v2?.sql).not.toMatch(/UPDATE\s+trips/i);
    expect(v2?.sql).not.toMatch(/UPDATE\s+expenses/i);
  });

  it('the shipped v1 migration SQL is unchanged', () => {
    const v1 = MIGRATIONS.find((m) => m.version === 1);
    expect(v1).toBeDefined();
    expect(v1?.sql).toContain('CREATE TABLE IF NOT EXISTS trips');
    expect(v1?.sql).toContain('CREATE TABLE IF NOT EXISTS expenses');
    expect(v1?.sql).not.toContain('cash_movements');
  });
});
