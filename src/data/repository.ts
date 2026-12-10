import type { CashMovement, Expense, Note, Trip } from './types';

/**
 * Repository interface — the ONLY way the service layer (and therefore the UI
 * and any future agent) may touch stored data. The production implementation
 * is SQLite (sqliteRepository.ts); tests use an in-memory fake.
 */
export interface KoncarRepository {
  /** Create tables if needed. Safe to call repeatedly. */
  init(): Promise<void>;

  insertTrip(trip: Trip): Promise<void>;
  getTripById(id: string): Promise<Trip | null>;
  /** All trips, newest first (by createdAt). */
  listTrips(): Promise<Trip[]>;
  updateTrip(trip: Trip): Promise<void>;
  /** Deletes the trip and all of its expenses and cash movements. */
  deleteTrip(id: string): Promise<void>;

  insertExpense(expense: Expense): Promise<void>;
  getExpenseById(id: string): Promise<Expense | null>;
  /** Expenses of one trip, oldest first (by date, then time). */
  listExpensesByTrip(tripId: string): Promise<Expense[]>;
  /** All expenses across all trips. */
  listAllExpenses(): Promise<Expense[]>;
  deleteExpense(id: string): Promise<void>;

  insertCashMovement(movement: CashMovement): Promise<void>;
  getCashMovementById(id: string): Promise<CashMovement | null>;
  /** Cash movements of one trip, oldest first (by date, then time). */
  listCashMovementsByTrip(tripId: string): Promise<CashMovement[]>;
  /** All cash movements across all trips. */
  listAllCashMovements(): Promise<CashMovement[]>;
  deleteCashMovement(id: string): Promise<void>;

  insertNote(note: Note): Promise<void>;
  getNoteById(id: string): Promise<Note | null>;
  /** All standalone notes, newest first (by createdAt). */
  listNotes(): Promise<Note[]>;
  updateNote(note: Note): Promise<void>;
  deleteNote(id: string): Promise<void>;
}
