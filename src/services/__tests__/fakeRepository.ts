import type { KoncarRepository } from '../../data/repository';
import type { CashMovement, Expense, Note, Trip } from '../../data/types';

/**
 * In-memory KoncarRepository for plain-node Jest tests (no native modules).
 * Mirrors the SQLite implementation's observable behaviour: trips newest
 * first, expenses and cash movements oldest first, deleteTrip cascades to
 * expenses and cash movements, notes newest first.
 */
export class FakeRepository implements KoncarRepository {
  private trips = new Map<string, Trip>();
  private expenses = new Map<string, Expense>();
  private cashMovements = new Map<string, CashMovement>();
  private notes = new Map<string, Note>();
  private sequence = 0;
  private insertionOrder = new Map<string, number>();

  async init(): Promise<void> {
    // Nothing to set up in memory.
  }

  async insertTrip(trip: Trip): Promise<void> {
    this.trips.set(trip.id, { ...trip });
    this.insertionOrder.set(trip.id, this.sequence++);
  }

  async getTripById(id: string): Promise<Trip | null> {
    const trip = this.trips.get(id);
    return trip ? { ...trip } : null;
  }

  async listTrips(): Promise<Trip[]> {
    return [...this.trips.values()]
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return b.createdAt.localeCompare(a.createdAt);
        }
        return (
          (this.insertionOrder.get(b.id) ?? 0) -
          (this.insertionOrder.get(a.id) ?? 0)
        );
      })
      .map((t) => ({ ...t }));
  }

  async updateTrip(trip: Trip): Promise<void> {
    this.trips.set(trip.id, { ...trip });
  }

  async deleteTrip(id: string): Promise<void> {
    this.trips.delete(id);
    for (const [expenseId, expense] of this.expenses) {
      if (expense.tripId === id) {
        this.expenses.delete(expenseId);
      }
    }
    for (const [movementId, movement] of this.cashMovements) {
      if (movement.tripId === id) {
        this.cashMovements.delete(movementId);
      }
    }
  }

  async insertExpense(expense: Expense): Promise<void> {
    this.expenses.set(expense.id, { ...expense });
  }

  async getExpenseById(id: string): Promise<Expense | null> {
    const expense = this.expenses.get(id);
    return expense ? { ...expense } : null;
  }

  async listExpensesByTrip(tripId: string): Promise<Expense[]> {
    return [...this.expenses.values()]
      .filter((e) => e.tripId === tripId)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      .map((e) => ({ ...e }));
  }

  async listAllExpenses(): Promise<Expense[]> {
    return [...this.expenses.values()]
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      .map((e) => ({ ...e }));
  }

  async deleteExpense(id: string): Promise<void> {
    this.expenses.delete(id);
  }

  async insertCashMovement(movement: CashMovement): Promise<void> {
    this.cashMovements.set(movement.id, { ...movement });
  }

  async getCashMovementById(id: string): Promise<CashMovement | null> {
    const movement = this.cashMovements.get(id);
    return movement ? { ...movement } : null;
  }

  async listCashMovementsByTrip(tripId: string): Promise<CashMovement[]> {
    return [...this.cashMovements.values()]
      .filter((m) => m.tripId === tripId)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      .map((m) => ({ ...m }));
  }

  async listAllCashMovements(): Promise<CashMovement[]> {
    return [...this.cashMovements.values()]
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time) ||
          a.createdAt.localeCompare(b.createdAt),
      )
      .map((m) => ({ ...m }));
  }

  async deleteCashMovement(id: string): Promise<void> {
    this.cashMovements.delete(id);
  }

  async insertNote(note: Note): Promise<void> {
    this.notes.set(note.id, { ...note });
    this.insertionOrder.set(note.id, this.sequence++);
  }

  async getNoteById(id: string): Promise<Note | null> {
    const note = this.notes.get(id);
    return note ? { ...note } : null;
  }

  async listNotes(): Promise<Note[]> {
    return [...this.notes.values()]
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return b.createdAt.localeCompare(a.createdAt);
        }
        return (
          (this.insertionOrder.get(b.id) ?? 0) -
          (this.insertionOrder.get(a.id) ?? 0)
        );
      })
      .map((n) => ({ ...n }));
  }

  async updateNote(note: Note): Promise<void> {
    this.notes.set(note.id, { ...note });
  }

  async deleteNote(id: string): Promise<void> {
    this.notes.delete(id);
  }
}
