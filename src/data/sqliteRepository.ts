import * as SQLite from 'expo-sqlite';

import { runMigrations, type MigrationDb } from './migrations';
import type { KoncarRepository } from './repository';
import type {
  CashMovement,
  CashMovementKind,
  Expense,
  ExpenseLeg,
  ExpenseType,
  Note,
  Trip,
  TripStatus,
} from './types';

const DATABASE_NAME = 'koncar.db';

interface TripRow {
  id: string;
  name: string;
  driver_name: string;
  start_date: string;
  status: TripStatus;
  income_up: number;
  income_down: number;
  home_extra: number;
  home_extra_note: string;
  /** Added by schema v3; always present once init() has migrated. */
  note: string;
  created_at: string;
  updated_at: string;
}

interface NoteRow {
  id: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
}

function rowToNote(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface ExpenseRow {
  id: string;
  trip_id: string;
  date: string;
  time: string;
  type: ExpenseType;
  leg: ExpenseLeg;
  amount: number;
  note: string;
  created_at: string;
  updated_at: string;
}

interface CashMovementRow {
  id: string;
  trip_id: string;
  date: string;
  time: string;
  kind: CashMovementKind;
  amount: number;
  note: string;
  created_at: string;
  updated_at: string;
}

function rowToCashMovement(row: CashMovementRow): CashMovement {
  return {
    id: row.id,
    tripId: row.trip_id,
    date: row.date,
    time: row.time,
    kind: row.kind,
    amount: row.amount,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToTrip(row: TripRow): Trip {
  return {
    id: row.id,
    name: row.name,
    driverName: row.driver_name,
    startDate: row.start_date,
    status: row.status,
    incomeUp: row.income_up,
    incomeDown: row.income_down,
    homeExtra: row.home_extra,
    homeExtraNote: row.home_extra_note,
    note: row.note ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    tripId: row.trip_id,
    date: row.date,
    time: row.time,
    type: row.type,
    leg: row.leg,
    amount: row.amount,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * SQLite implementation of KoncarRepository using expo-sqlite's async API
 * (SDK 58: openDatabaseAsync / execAsync / runAsync / getFirstAsync /
 * getAllAsync). Money columns are INTEGER kyat.
 */
export class SqliteKoncarRepository implements KoncarRepository {
  private db: SQLite.SQLiteDatabase | null = null;

  private async database(): Promise<SQLite.SQLiteDatabase> {
    if (!this.db) {
      this.db = await SQLite.openDatabaseAsync(DATABASE_NAME);
    }
    return this.db;
  }

  async init(): Promise<void> {
    const db = await this.database();
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
    `);
    // Schema comes from ordered migrations (PRAGMA user_version); see
    // migrations.ts. The adapter exposes only the minimal MigrationDb
    // surface, so no SQLite types leak past this file.
    const migrationDb: MigrationDb = {
      getUserVersion: async () => {
        const row = await db.getFirstAsync<{ user_version: number }>(
          'PRAGMA user_version',
        );
        return row?.user_version ?? 0;
      },
      setUserVersion: async (version: number) => {
        // version is an integer produced by our own migration list.
        await db.execAsync(`PRAGMA user_version = ${Math.trunc(version)}`);
      },
      exec: async (sql: string) => {
        await db.execAsync(sql);
      },
    };
    await runMigrations(migrationDb);
  }

  async insertTrip(trip: Trip): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `INSERT INTO trips (id, name, driver_name, start_date, status, income_up,
         income_down, home_extra, home_extra_note, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      trip.id,
      trip.name,
      trip.driverName,
      trip.startDate,
      trip.status,
      trip.incomeUp,
      trip.incomeDown,
      trip.homeExtra,
      trip.homeExtraNote,
      trip.note,
      trip.createdAt,
      trip.updatedAt,
    );
  }

  async getTripById(id: string): Promise<Trip | null> {
    const db = await this.database();
    const row = await db.getFirstAsync<TripRow>('SELECT * FROM trips WHERE id = ?', id);
    return row ? rowToTrip(row) : null;
  }

  async listTrips(): Promise<Trip[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<TripRow>(
      'SELECT * FROM trips ORDER BY created_at DESC, id DESC',
    );
    return rows.map(rowToTrip);
  }

  async updateTrip(trip: Trip): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `UPDATE trips SET name = ?, driver_name = ?, start_date = ?, status = ?,
         income_up = ?, income_down = ?, home_extra = ?, home_extra_note = ?,
         note = ?, updated_at = ?
       WHERE id = ?`,
      trip.name,
      trip.driverName,
      trip.startDate,
      trip.status,
      trip.incomeUp,
      trip.incomeDown,
      trip.homeExtra,
      trip.homeExtraNote,
      trip.note,
      trip.updatedAt,
      trip.id,
    );
  }

  async deleteTrip(id: string): Promise<void> {
    const db = await this.database();
    // Explicit child deletes so behaviour does not depend on FK pragma state.
    await db.runAsync('DELETE FROM expenses WHERE trip_id = ?', id);
    await db.runAsync('DELETE FROM cash_movements WHERE trip_id = ?', id);
    await db.runAsync('DELETE FROM trips WHERE id = ?', id);
  }

  async insertExpense(expense: Expense): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `INSERT INTO expenses (id, trip_id, date, time, type, leg, amount, note,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      expense.id,
      expense.tripId,
      expense.date,
      expense.time,
      expense.type,
      expense.leg,
      expense.amount,
      expense.note,
      expense.createdAt,
      expense.updatedAt,
    );
  }

  async getExpenseById(id: string): Promise<Expense | null> {
    const db = await this.database();
    const row = await db.getFirstAsync<ExpenseRow>(
      'SELECT * FROM expenses WHERE id = ?',
      id,
    );
    return row ? rowToExpense(row) : null;
  }

  async listExpensesByTrip(tripId: string): Promise<Expense[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<ExpenseRow>(
      'SELECT * FROM expenses WHERE trip_id = ? ORDER BY date ASC, time ASC, created_at ASC',
      tripId,
    );
    return rows.map(rowToExpense);
  }

  async listAllExpenses(): Promise<Expense[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<ExpenseRow>(
      'SELECT * FROM expenses ORDER BY date ASC, time ASC, created_at ASC',
    );
    return rows.map(rowToExpense);
  }

  async deleteExpense(id: string): Promise<void> {
    const db = await this.database();
    await db.runAsync('DELETE FROM expenses WHERE id = ?', id);
  }

  async insertCashMovement(movement: CashMovement): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `INSERT INTO cash_movements (id, trip_id, date, time, kind, amount, note,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      movement.id,
      movement.tripId,
      movement.date,
      movement.time,
      movement.kind,
      movement.amount,
      movement.note,
      movement.createdAt,
      movement.updatedAt,
    );
  }

  async getCashMovementById(id: string): Promise<CashMovement | null> {
    const db = await this.database();
    const row = await db.getFirstAsync<CashMovementRow>(
      'SELECT * FROM cash_movements WHERE id = ?',
      id,
    );
    return row ? rowToCashMovement(row) : null;
  }

  async listCashMovementsByTrip(tripId: string): Promise<CashMovement[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<CashMovementRow>(
      'SELECT * FROM cash_movements WHERE trip_id = ? ORDER BY date ASC, time ASC, created_at ASC',
      tripId,
    );
    return rows.map(rowToCashMovement);
  }

  async listAllCashMovements(): Promise<CashMovement[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<CashMovementRow>(
      'SELECT * FROM cash_movements ORDER BY date ASC, time ASC, created_at ASC',
    );
    return rows.map(rowToCashMovement);
  }

  async deleteCashMovement(id: string): Promise<void> {
    const db = await this.database();
    await db.runAsync('DELETE FROM cash_movements WHERE id = ?', id);
  }

  async insertNote(note: Note): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `INSERT INTO notes (id, title, body, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      note.id,
      note.title,
      note.body,
      note.createdAt,
      note.updatedAt,
    );
  }

  async getNoteById(id: string): Promise<Note | null> {
    const db = await this.database();
    const row = await db.getFirstAsync<NoteRow>(
      'SELECT * FROM notes WHERE id = ?',
      id,
    );
    return row ? rowToNote(row) : null;
  }

  async listNotes(): Promise<Note[]> {
    const db = await this.database();
    const rows = await db.getAllAsync<NoteRow>(
      'SELECT * FROM notes ORDER BY created_at DESC, id DESC',
    );
    return rows.map(rowToNote);
  }

  async updateNote(note: Note): Promise<void> {
    const db = await this.database();
    await db.runAsync(
      `UPDATE notes SET title = ?, body = ?, updated_at = ? WHERE id = ?`,
      note.title,
      note.body,
      note.updatedAt,
      note.id,
    );
  }

  async deleteNote(id: string): Promise<void> {
    const db = await this.database();
    await db.runAsync('DELETE FROM notes WHERE id = ?', id);
  }
}

let sharedRepository: SqliteKoncarRepository | null = null;

/** App-wide repository instance (opens the DB lazily on first use). */
export function getAppRepository(): KoncarRepository {
  if (!sharedRepository) {
    sharedRepository = new SqliteKoncarRepository();
  }
  return sharedRepository;
}
