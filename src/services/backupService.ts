import {
  CASH_MOVEMENT_KINDS,
  EXPENSE_LEGS,
  EXPENSE_TYPES,
  TRIP_STATUSES,
} from '../constants';
import { CURRENT_SCHEMA_VERSION } from '../data/migrations';
import type { KoncarRepository } from '../data/repository';
import type { SafetyBackupStore } from '../data/safetyBackupStore';
import type {
  CashMovement,
  CashMovementKind,
  Expense,
  ExpenseLeg,
  ExpenseType,
  Note,
  Trip,
  TripStatus,
} from '../data/types';

/**
 * Backup export / import (Step 3; cash movements added in Step 4; trip
 * notes + standalone notes added in Step 6).
 *
 * Export shape (versioned JSON, one file):
 *   { app: "koncar", schemaVersion, exportedAt, trips: [...],
 *     expenses: [...], cashMovements: [...], notes: [...] }
 * schemaVersion is the database schema version (PRAGMA user_version). The
 * repository's init() migrates the database to CURRENT_SCHEMA_VERSION before
 * anything else runs, so that constant is the live user_version.
 *
 * Import is REPLACE-ALL and strictly validated: any shape mismatch rejects
 * the whole file and imports nothing. Before replacing, the current data is
 * snapshotted through exportData and written to the SafetyBackupStore, so a
 * mistaken import can be undone by importing the safety copy back.
 * Backward compatibility: a v1 backup (schemaVersion 1) has no cashMovements
 * field at all — it is accepted and treated as an empty movement list.
 * Likewise, backups from before Step 6 have no notes field and their trips
 * carry no `note` — both default to empty. API keys for the Agent tab are
 * NEVER part of a backup (they live in the device secure store only).
 * All money stays integer kyat; calculation rules are untouched.
 */

export const BACKUP_APP_NAME = 'koncar';

export interface KoncarBackup {
  app: typeof BACKUP_APP_NAME;
  schemaVersion: number;
  /** ISO timestamp of the export */
  exportedAt: string;
  trips: Trip[];
  expenses: Expense[];
  cashMovements: CashMovement[];
  /** Standalone notes (Step 6); absent in pre-Step-6 backups. */
  notes: Note[];
}

export class BackupValidationError extends Error {
  constructor(reason: string) {
    super(`Invalid koncar backup: ${reason}`);
    this.name = 'BackupValidationError';
  }
}

export async function exportData(repo: KoncarRepository): Promise<KoncarBackup> {
  const trips = await repo.listTrips();
  const expenses = await repo.listAllExpenses();
  const cashMovements = await repo.listAllCashMovements();
  const notes = await repo.listNotes();
  return {
    app: BACKUP_APP_NAME,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    trips,
    expenses,
    cashMovements,
    notes,
  };
}

export interface ImportResult {
  tripCount: number;
  expenseCount: number;
}

/**
 * Validate `parsed` (an already-JSON.parsed value of unknown shape) and, when
 * valid, replace ALL stored data with the backup's contents.
 *
 * Order of operations is deliberate:
 *   1. Validate everything — on any mismatch throw BackupValidationError and
 *      import nothing (the store is untouched, no snapshot taken).
 *   2. Snapshot the current data via exportData into the safety store.
 *   3. Replace: delete every existing trip (cascades to its expenses and
 *      cash movements), then insert the backup's trips, expenses and cash
 *      movements with their original ids and timestamps.
 * The replace uses only the existing repository surface (no interface
 * change); it is not transactional, which is exactly what the safety
 * snapshot protects against.
 */
export async function importData(
  repo: KoncarRepository,
  parsed: unknown,
  safetyStore: SafetyBackupStore,
): Promise<ImportResult> {
  const backup = validateBackup(parsed);

  const current = await exportData(repo);
  await safetyStore.save(JSON.stringify(current));

  const existingTrips = await repo.listTrips();
  for (const trip of existingTrips) {
    await repo.deleteTrip(trip.id);
  }
  const existingNotes = await repo.listNotes();
  for (const note of existingNotes) {
    await repo.deleteNote(note.id);
  }
  for (const trip of backup.trips) {
    await repo.insertTrip(trip);
  }
  for (const expense of backup.expenses) {
    await repo.insertExpense(expense);
  }
  for (const movement of backup.cashMovements) {
    await repo.insertCashMovement(movement);
  }
  for (const note of backup.notes) {
    await repo.insertNote(note);
  }

  return { tripCount: backup.trips.length, expenseCount: backup.expenses.length };
}

// ---------------------------------------------------------------------------
// Strict shape validation. Every check throws BackupValidationError; records
// are rebuilt field by field so unknown extra fields never reach storage.
// ---------------------------------------------------------------------------

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

const EXPENSE_TYPE_VALUES: ReadonlySet<string> = new Set(
  EXPENSE_TYPES.map((t) => t.value),
);
const TRIP_STATUS_VALUES: ReadonlySet<string> = new Set(TRIP_STATUSES);
const EXPENSE_LEG_VALUES: ReadonlySet<string> = new Set(EXPENSE_LEGS);
const CASH_MOVEMENT_KIND_VALUES: ReadonlySet<string> = new Set(
  CASH_MOVEMENT_KINDS.map((k) => k.value),
);

function fail(reason: string): never {
  throw new BackupValidationError(reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    fail(`${field} must be a string`);
  }
  return value;
}

function requireNonEmptyString(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (!s) {
    fail(`${field} must not be empty`);
  }
  return s;
}

function requireNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`${field} must be a non-negative integer`);
  }
  return value;
}

function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    fail(`${field} must be a positive integer`);
  }
  return value;
}

function requireDate(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (!DATE_PATTERN.test(s)) {
    fail(`${field} must be a YYYY-MM-DD date`);
  }
  const month = Number(s.slice(5, 7));
  const day = Number(s.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    fail(`${field} must be a valid calendar date`);
  }
  return s;
}

function requireTime(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (!TIME_PATTERN.test(s)) {
    fail(`${field} must be an HH:MM time`);
  }
  const hour = Number(s.slice(0, 2));
  const minute = Number(s.slice(3, 5));
  if (hour > 23 || minute > 59) {
    fail(`${field} must be a valid time of day`);
  }
  return s;
}

function validateTrip(raw: unknown, index: number): Trip {
  const at = `trips[${index}]`;
  if (!isRecord(raw)) {
    fail(`${at} must be an object`);
  }
  const status = requireString(raw.status, `${at}.status`);
  if (!TRIP_STATUS_VALUES.has(status)) {
    fail(`${at}.status is not a known trip status`);
  }
  return {
    id: requireNonEmptyString(raw.id, `${at}.id`),
    name: requireString(raw.name, `${at}.name`),
    driverName: requireString(raw.driverName, `${at}.driverName`),
    startDate: requireDate(raw.startDate, `${at}.startDate`),
    status: status as TripStatus,
    incomeUp: requireNonNegativeInt(raw.incomeUp, `${at}.incomeUp`),
    incomeDown: requireNonNegativeInt(raw.incomeDown, `${at}.incomeDown`),
    homeExtra: requireNonNegativeInt(raw.homeExtra, `${at}.homeExtra`),
    homeExtraNote: requireString(raw.homeExtraNote, `${at}.homeExtraNote`),
    // Trips in pre-Step-6 backups carry no note; it defaults to ''.
    note:
      raw.note === undefined
        ? ''
        : requireString(raw.note, `${at}.note`),
    createdAt: requireNonEmptyString(raw.createdAt, `${at}.createdAt`),
    updatedAt: requireNonEmptyString(raw.updatedAt, `${at}.updatedAt`),
  };
}

function validateNote(raw: unknown, index: number): Note {
  const at = `notes[${index}]`;
  if (!isRecord(raw)) {
    fail(`${at} must be an object`);
  }
  return {
    id: requireNonEmptyString(raw.id, `${at}.id`),
    title: requireString(raw.title, `${at}.title`),
    body: requireString(raw.body, `${at}.body`),
    createdAt: requireNonEmptyString(raw.createdAt, `${at}.createdAt`),
    updatedAt: requireNonEmptyString(raw.updatedAt, `${at}.updatedAt`),
  };
}

function validateExpense(
  raw: unknown,
  index: number,
  tripIds: ReadonlySet<string>,
): Expense {
  const at = `expenses[${index}]`;
  if (!isRecord(raw)) {
    fail(`${at} must be an object`);
  }
  const type = requireString(raw.type, `${at}.type`);
  if (!EXPENSE_TYPE_VALUES.has(type)) {
    fail(`${at}.type is not a known expense type`);
  }
  const leg = requireString(raw.leg, `${at}.leg`);
  if (!EXPENSE_LEG_VALUES.has(leg)) {
    fail(`${at}.leg is not a known expense leg`);
  }
  const tripId = requireNonEmptyString(raw.tripId, `${at}.tripId`);
  if (!tripIds.has(tripId)) {
    fail(`${at}.tripId does not match any trip in the backup`);
  }
  return {
    id: requireNonEmptyString(raw.id, `${at}.id`),
    tripId,
    date: requireDate(raw.date, `${at}.date`),
    time: requireTime(raw.time, `${at}.time`),
    type: type as ExpenseType,
    leg: leg as ExpenseLeg,
    amount: requirePositiveInt(raw.amount, `${at}.amount`),
    note: requireString(raw.note, `${at}.note`),
    createdAt: requireNonEmptyString(raw.createdAt, `${at}.createdAt`),
    updatedAt: requireNonEmptyString(raw.updatedAt, `${at}.updatedAt`),
  };
}

function validateCashMovement(
  raw: unknown,
  index: number,
  tripIds: ReadonlySet<string>,
): CashMovement {
  const at = `cashMovements[${index}]`;
  if (!isRecord(raw)) {
    fail(`${at} must be an object`);
  }
  const kind = requireString(raw.kind, `${at}.kind`);
  if (!CASH_MOVEMENT_KIND_VALUES.has(kind)) {
    fail(`${at}.kind is not a known cash movement kind`);
  }
  const tripId = requireNonEmptyString(raw.tripId, `${at}.tripId`);
  if (!tripIds.has(tripId)) {
    fail(`${at}.tripId does not match any trip in the backup`);
  }
  return {
    id: requireNonEmptyString(raw.id, `${at}.id`),
    tripId,
    date: requireDate(raw.date, `${at}.date`),
    time: requireTime(raw.time, `${at}.time`),
    kind: kind as CashMovementKind,
    amount: requirePositiveInt(raw.amount, `${at}.amount`),
    note: requireString(raw.note, `${at}.note`),
    createdAt: requireNonEmptyString(raw.createdAt, `${at}.createdAt`),
    updatedAt: requireNonEmptyString(raw.updatedAt, `${at}.updatedAt`),
  };
}

export function validateBackup(parsed: unknown): KoncarBackup {
  if (!isRecord(parsed)) {
    fail('top level must be a JSON object');
  }
  if (parsed.app !== BACKUP_APP_NAME) {
    fail(`app must be "${BACKUP_APP_NAME}"`);
  }
  const schemaVersion = parsed.schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    fail('schemaVersion must be an integer');
  }
  if (schemaVersion > CURRENT_SCHEMA_VERSION) {
    fail(
      `schemaVersion ${schemaVersion} is newer than this app supports (${CURRENT_SCHEMA_VERSION}); update the app first`,
    );
  }
  if (schemaVersion < 1) {
    fail('schemaVersion must be at least 1');
  }
  const exportedAt = requireNonEmptyString(parsed.exportedAt, 'exportedAt');
  if (Number.isNaN(Date.parse(exportedAt))) {
    fail('exportedAt must be an ISO timestamp');
  }
  if (!Array.isArray(parsed.trips)) {
    fail('trips must be an array');
  }
  if (!Array.isArray(parsed.expenses)) {
    fail('expenses must be an array');
  }

  const trips = parsed.trips.map((raw, i) => validateTrip(raw, i));
  const tripIds = new Set<string>();
  for (const trip of trips) {
    if (tripIds.has(trip.id)) {
      fail(`duplicate trip id: ${trip.id}`);
    }
    tripIds.add(trip.id);
  }

  const expenses = parsed.expenses.map((raw, i) =>
    validateExpense(raw, i, tripIds),
  );
  const expenseIds = new Set<string>();
  for (const expense of expenses) {
    if (expenseIds.has(expense.id)) {
      fail(`duplicate expense id: ${expense.id}`);
    }
    expenseIds.add(expense.id);
  }

  // v1 backups predate cash movements: the field is absent entirely and is
  // treated as an empty list. When present (v2+), it is validated as strictly
  // as every other record.
  let cashMovements: CashMovement[] = [];
  if (parsed.cashMovements !== undefined) {
    if (!Array.isArray(parsed.cashMovements)) {
      fail('cashMovements must be an array');
    }
    cashMovements = parsed.cashMovements.map((raw, i) =>
      validateCashMovement(raw, i, tripIds),
    );
    const movementIds = new Set<string>();
    for (const movement of cashMovements) {
      if (movementIds.has(movement.id)) {
        fail(`duplicate cash movement id: ${movement.id}`);
      }
      movementIds.add(movement.id);
    }
  }

  // Pre-Step-6 backups have no notes field at all: treated as an empty
  // list, exactly like cashMovements in v1 backups. When present, notes are
  // validated as strictly as every other record.
  let notes: Note[] = [];
  if (parsed.notes !== undefined) {
    if (!Array.isArray(parsed.notes)) {
      fail('notes must be an array');
    }
    notes = parsed.notes.map((raw, i) => validateNote(raw, i));
    const noteIds = new Set<string>();
    for (const note of notes) {
      if (noteIds.has(note.id)) {
        fail(`duplicate note id: ${note.id}`);
      }
      noteIds.add(note.id);
    }
  }

  return {
    app: BACKUP_APP_NAME,
    schemaVersion,
    exportedAt,
    trips,
    expenses,
    cashMovements,
    notes,
  };
}
