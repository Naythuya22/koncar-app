import { HOME_EXTRA_TYPE } from '../constants';
import type { KoncarRepository } from '../data/repository';
import type {
  CashMovement,
  CashMovementKind,
  Expense,
  ExpenseLeg,
  ExpenseType,
  Trip,
} from '../data/types';

/**
 * Trip/expense service layer — UI-independent business logic.
 * The UI and any future agent must call these functions; only the repository
 * underneath them touches storage.
 *
 * Calculation rules (Step 5 semantics — two separate questions, two sums):
 *   freightIncome (ကားခ)   = income_up + income_down
 *   homeExtra              = trip-level home_extra
 *                          + sum(expenses where type = 'home_extra')
 *   totalExpense           = sum(expenses where type != 'home_extra')
 *   profit (အမြတ်/အရှုံး) = freightIncome - totalExpense
 * Trip-level home_extra and home_extra expense rows are two distinct home
 * money sources; each is counted exactly once.
 *
 * Home money (အိမ်ကထပ်ပေး) is NOT income: it is cash the household handed
 * over for the trip, so it belongs to the driver settlement (Step 4 ledger):
 *   cashGiven     = sum(movements where kind = 'given')
 *   totalGiven    = cashGiven + homeExtra
 *   totalReturned = sum(movements where kind = 'returned')
 *
 * Step 5.1 (owner correction, 2026-12-10): the driver also collects ALL
 * freight in cash — both legs — and holds it until he returns home and
 * hands over cash + accounts together. The settlement therefore reconciles
 * EVERYTHING in the driver's hands, not just what was handed to him:
 *   driverHeld    = totalGiven + freightIncome
 *   settlement    = driverHeld - totalExpense - totalReturned
 * settlement = 0 → စာရင်းကိုက်; > 0 → driver still holds cash to hand back;
 * < 0 → driver spent beyond everything he held (owner owes the difference).
 * Profit is unaffected: it stays freightIncome - totalExpense.
 * All money is integer kyat.
 */

export class TripNotFoundError extends Error {
  constructor(tripId: string) {
    super(`Trip not found: ${tripId}`);
    this.name = 'TripNotFoundError';
  }
}

export class ExpenseNotFoundError extends Error {
  constructor(expenseId: string) {
    super(`Expense not found: ${expenseId}`);
    this.name = 'ExpenseNotFoundError';
  }
}

export class CashMovementNotFoundError extends Error {
  constructor(movementId: string) {
    super(`Cash movement not found: ${movementId}`);
    this.name = 'CashMovementNotFoundError';
  }
}

export class InvalidStatusTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Invalid trip status transition: ${from} -> ${to}`);
    this.name = 'InvalidStatusTransitionError';
  }
}

export class TripNotActiveError extends Error {
  constructor(tripId: string, status: string) {
    super(`Trip ${tripId} is not active (status: ${status}); records can only be added to an active trip`);
    this.name = 'TripNotActiveError';
  }
}

/** RFC4122 v4 uuid without an extra dependency. */
export function newId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function assertIntegerKyat(value: number, field: string): void {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative integer (kyat)`);
  }
}

async function requireTrip(repo: KoncarRepository, tripId: string): Promise<Trip> {
  const trip = await repo.getTripById(tripId);
  if (!trip) {
    throw new TripNotFoundError(tripId);
  }
  return trip;
}

export interface CreateTripInput {
  name: string;
  driverName: string;
  /** YYYY-MM-DD */
  startDate: string;
  incomeUp?: number;
  incomeDown?: number;
  homeExtra?: number;
  homeExtraNote?: string;
  /** General trip note (Step 6). */
  note?: string;
}

export async function createTrip(
  repo: KoncarRepository,
  input: CreateTripInput,
): Promise<Trip> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Trip name is required');
  }
  const incomeUp = input.incomeUp ?? 0;
  const incomeDown = input.incomeDown ?? 0;
  const homeExtra = input.homeExtra ?? 0;
  assertIntegerKyat(incomeUp, 'incomeUp');
  assertIntegerKyat(incomeDown, 'incomeDown');
  assertIntegerKyat(homeExtra, 'homeExtra');

  const ts = nowIso();
  const trip: Trip = {
    id: newId(),
    name,
    driverName: input.driverName.trim(),
    startDate: input.startDate,
    status: 'pending',
    incomeUp,
    incomeDown,
    homeExtra,
    homeExtraNote: input.homeExtraNote ?? '',
    note: input.note ?? '',
    createdAt: ts,
    updatedAt: ts,
  };
  await repo.insertTrip(trip);
  return trip;
}

/** Set (or clear) the trip's general note (Step 6). */
export async function updateTripNote(
  repo: KoncarRepository,
  tripId: string,
  note: string,
): Promise<Trip> {
  const trip = await requireTrip(repo, tripId);
  const updated: Trip = { ...trip, note, updatedAt: nowIso() };
  await repo.updateTrip(updated);
  return updated;
}

export interface UpdateTripIncomeInput {
  incomeUp: number;
  incomeDown: number;
  homeExtra: number;
  homeExtraNote?: string;
}

export async function updateTripIncome(
  repo: KoncarRepository,
  tripId: string,
  input: UpdateTripIncomeInput,
): Promise<Trip> {
  assertIntegerKyat(input.incomeUp, 'incomeUp');
  assertIntegerKyat(input.incomeDown, 'incomeDown');
  assertIntegerKyat(input.homeExtra, 'homeExtra');
  const trip = await requireTrip(repo, tripId);
  const updated: Trip = {
    ...trip,
    incomeUp: input.incomeUp,
    incomeDown: input.incomeDown,
    homeExtra: input.homeExtra,
    homeExtraNote: input.homeExtraNote ?? trip.homeExtraNote,
    updatedAt: nowIso(),
  };
  await repo.updateTrip(updated);
  return updated;
}

export async function startTrip(repo: KoncarRepository, tripId: string): Promise<Trip> {
  const trip = await requireTrip(repo, tripId);
  if (trip.status !== 'pending') {
    throw new InvalidStatusTransitionError(trip.status, 'active');
  }
  const updated: Trip = { ...trip, status: 'active', updatedAt: nowIso() };
  await repo.updateTrip(updated);
  return updated;
}

export async function completeTrip(repo: KoncarRepository, tripId: string): Promise<Trip> {
  const trip = await requireTrip(repo, tripId);
  if (trip.status !== 'active') {
    throw new InvalidStatusTransitionError(trip.status, 'completed');
  }
  const updated: Trip = { ...trip, status: 'completed', updatedAt: nowIso() };
  await repo.updateTrip(updated);
  return updated;
}

/** Deletes the trip and all of its expenses and cash movements. */
export async function deleteTrip(repo: KoncarRepository, tripId: string): Promise<void> {
  await requireTrip(repo, tripId);
  await repo.deleteTrip(tripId);
}

export interface AddExpenseInput {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) */
  time: string;
  type: ExpenseType;
  leg: ExpenseLeg;
  /** Integer kyat, > 0 */
  amount: number;
  note?: string;
}

export async function addExpense(
  repo: KoncarRepository,
  tripId: string,
  input: AddExpenseInput,
): Promise<Expense> {
  const trip = await requireTrip(repo, tripId);
  if (trip.status !== 'active') {
    throw new TripNotActiveError(tripId, trip.status);
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error('amount must be a positive integer (kyat)');
  }
  const ts = nowIso();
  const expense: Expense = {
    id: newId(),
    tripId,
    date: input.date,
    time: input.time,
    type: input.type,
    leg: input.leg,
    amount: input.amount,
    note: input.note ?? '',
    createdAt: ts,
    updatedAt: ts,
  };
  await repo.insertExpense(expense);
  return expense;
}

export async function deleteExpense(
  repo: KoncarRepository,
  expenseId: string,
): Promise<void> {
  const expense = await repo.getExpenseById(expenseId);
  if (!expense) {
    throw new ExpenseNotFoundError(expenseId);
  }
  await repo.deleteExpense(expenseId);
}

export interface AddCashMovementInput {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) */
  time: string;
  kind: CashMovementKind;
  /** Integer kyat, > 0 */
  amount: number;
  note?: string;
}

/**
 * Record cash handed to the driver ('given': advance + top-ups) or handed
 * back ('returned'). Same guard as expenses: active trips only.
 */
export async function addCashMovement(
  repo: KoncarRepository,
  tripId: string,
  input: AddCashMovementInput,
): Promise<CashMovement> {
  const trip = await requireTrip(repo, tripId);
  if (trip.status !== 'active') {
    throw new TripNotActiveError(tripId, trip.status);
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error('amount must be a positive integer (kyat)');
  }
  const ts = nowIso();
  const movement: CashMovement = {
    id: newId(),
    tripId,
    date: input.date,
    time: input.time,
    kind: input.kind,
    amount: input.amount,
    note: input.note ?? '',
    createdAt: ts,
    updatedAt: ts,
  };
  await repo.insertCashMovement(movement);
  return movement;
}

export async function deleteCashMovement(
  repo: KoncarRepository,
  movementId: string,
): Promise<void> {
  const movement = await repo.getCashMovementById(movementId);
  if (!movement) {
    throw new CashMovementNotFoundError(movementId);
  }
  await repo.deleteCashMovement(movementId);
}

/**
 * Cash movements of one trip, oldest first (repository order: date, then
 * time). Throws TripNotFoundError when the trip does not exist.
 */
export async function listCashMovements(
  repo: KoncarRepository,
  tripId: string,
): Promise<CashMovement[]> {
  await requireTrip(repo, tripId);
  return repo.listCashMovementsByTrip(tripId);
}

export interface TripTotals {
  incomeUp: number;
  incomeDown: number;
  /** Freight income (ကားခ): incomeUp + incomeDown. home_extra is never income. */
  freightIncome: number;
  /** Trip-level home_extra */
  homeExtraTrip: number;
  /** Sum of expense rows with type 'home_extra' */
  homeExtraExpenses: number;
  /**
   * All home money (အိမ်ကထပ်ပေး): homeExtraTrip + homeExtraExpenses.
   * Counts toward totalGiven, never toward freightIncome.
   */
  homeExtra: number;
  totalExpense: number;
  /** Trip result (အမြတ်/အရှုံး): freightIncome − totalExpense */
  profit: number;
  /** Sum of cash movements with kind 'given' (Step 4) */
  cashGiven: number;
  /**
   * Everything handed over for the trip: cashGiven + homeExtra.
   * (Step 5 redefinition — in Step 4 this was cash movements only.)
   */
  totalGiven: number;
  /** Sum of cash movements with kind 'returned' (Step 4) */
  totalReturned: number;
  /**
   * Everything in the driver's hands (Step 5.1): totalGiven + freightIncome.
   * The driver collects all freight in cash and holds it, together with the
   * money handed to him, until he returns home.
   */
  driverHeld: number;
  /**
   * Settlement check: driverHeld − totalExpense − totalReturned
   * (= totalGiven + freightIncome − totalExpense − totalReturned).
   * 0 → စာရင်းကိုက်; > 0 → cash still with the driver; < 0 → driver covered
   * the difference out of pocket.
   */
  settlement: number;
}

export function computeTotals(
  trip: Trip,
  expenses: Expense[],
  movements: CashMovement[] = [],
): TripTotals {
  let homeExtraExpenses = 0;
  let totalExpense = 0;
  for (const e of expenses) {
    if (e.type === HOME_EXTRA_TYPE) {
      homeExtraExpenses += e.amount;
    } else {
      totalExpense += e.amount;
    }
  }
  const freightIncome = trip.incomeUp + trip.incomeDown;
  const homeExtra = trip.homeExtra + homeExtraExpenses;
  let cashGiven = 0;
  let totalReturned = 0;
  for (const m of movements) {
    if (m.kind === 'given') {
      cashGiven += m.amount;
    } else {
      totalReturned += m.amount;
    }
  }
  const totalGiven = cashGiven + homeExtra;
  const driverHeld = totalGiven + freightIncome;
  return {
    incomeUp: trip.incomeUp,
    incomeDown: trip.incomeDown,
    freightIncome,
    homeExtraTrip: trip.homeExtra,
    homeExtraExpenses,
    homeExtra,
    totalExpense,
    profit: freightIncome - totalExpense,
    cashGiven,
    totalGiven,
    totalReturned,
    driverHeld,
    settlement: driverHeld - totalExpense - totalReturned,
  };
}

export async function getTripTotals(
  repo: KoncarRepository,
  tripId: string,
): Promise<TripTotals> {
  const trip = await requireTrip(repo, tripId);
  const expenses = await repo.listExpensesByTrip(tripId);
  const movements = await repo.listCashMovementsByTrip(tripId);
  return computeTotals(trip, expenses, movements);
}

export interface TripSummary {
  trip: Trip;
  totals: TripTotals;
}

/** All trips, newest first, each with its computed totals. */
export async function listTrips(repo: KoncarRepository): Promise<TripSummary[]> {
  const trips = await repo.listTrips();
  const summaries: TripSummary[] = [];
  for (const trip of trips) {
    const expenses = await repo.listExpensesByTrip(trip.id);
    const movements = await repo.listCashMovementsByTrip(trip.id);
    summaries.push({ trip, totals: computeTotals(trip, expenses, movements) });
  }
  return summaries;
}

/**
 * Expense totals grouped by category. home_extra rows are not expenses
 * (they are home money, counted toward ပေးငွေ in the trip totals), so they
 * are excluded. Only categories that occur are present.
 * Pass a tripId to scope to one trip; omit for all trips.
 */
export async function categoryTotals(
  repo: KoncarRepository,
  tripId?: string,
): Promise<Partial<Record<ExpenseType, number>>> {
  const expenses = tripId
    ? await repo.listExpensesByTrip(tripId)
    : await repo.listAllExpenses();
  const totals: Partial<Record<ExpenseType, number>> = {};
  for (const e of expenses) {
    if (e.type === HOME_EXTRA_TYPE) {
      continue;
    }
    totals[e.type] = (totals[e.type] ?? 0) + e.amount;
  }
  return totals;
}

/** Read a single trip by id (throws TripNotFoundError when absent). */
export async function getTrip(
  repo: KoncarRepository,
  tripId: string,
): Promise<Trip> {
  return requireTrip(repo, tripId);
}

/**
 * Expenses of one trip, oldest first (repository order: date, then time).
 * Throws TripNotFoundError when the trip does not exist.
 */
export async function listExpenses(
  repo: KoncarRepository,
  tripId: string,
): Promise<Expense[]> {
  await requireTrip(repo, tripId);
  return repo.listExpensesByTrip(tripId);
}

export interface DataCounts {
  tripCount: number;
  expenseCount: number;
}

/** Overall record counts, for the Settings screen's data summary. */
export async function getDataCounts(
  repo: KoncarRepository,
): Promise<DataCounts> {
  const trips = await repo.listTrips();
  const expenses = await repo.listAllExpenses();
  return { tripCount: trips.length, expenseCount: expenses.length };
}

export interface TripReport {
  trip: Trip;
  totals: TripTotals;
  /** Expense totals by category for this trip only (home_extra excluded). */
  categories: Partial<Record<ExpenseType, number>>;
}

/**
 * One trip's report (v0.5.5): totals + per-trip category breakdown, so the
 * Reports screen can show a single trip instead of only combined totals.
 * Throws TripNotFoundError when the trip does not exist.
 */
export async function tripReport(
  repo: KoncarRepository,
  tripId: string,
): Promise<TripReport> {
  const trip = await requireTrip(repo, tripId);
  const [expenses, movements, categories] = await Promise.all([
    repo.listExpensesByTrip(tripId),
    repo.listCashMovementsByTrip(tripId),
    categoryTotals(repo, tripId),
  ]);
  return { trip, totals: computeTotals(trip, expenses, movements), categories };
}

export interface MonthlySummary {
  /** YYYY-MM */
  month: string;
  tripCount: number;
  /** Sum of freight income (ကားခ) over the month's trips */
  freightIncome: number;
  totalExpense: number;
  /** အမြတ်: freightIncome − totalExpense */
  profit: number;
  /** Sum of ပေးငွေ (cash given + home money) over the month's trips */
  totalGiven: number;
}

/**
 * Summary over trips whose startDate falls in the given month (YYYY-MM).
 * A trip contributes its full totals (all of its expenses), matching how the
 * report screen groups by trip.
 */
export async function monthlySummary(
  repo: KoncarRepository,
  month: string,
): Promise<MonthlySummary> {
  const trips = await repo.listTrips();
  let tripCount = 0;
  let freightIncome = 0;
  let totalExpense = 0;
  let totalGiven = 0;
  for (const trip of trips) {
    if (!trip.startDate.startsWith(month)) {
      continue;
    }
    const expenses = await repo.listExpensesByTrip(trip.id);
    const movements = await repo.listCashMovementsByTrip(trip.id);
    const totals = computeTotals(trip, expenses, movements);
    tripCount += 1;
    freightIncome += totals.freightIncome;
    totalExpense += totals.totalExpense;
    totalGiven += totals.totalGiven;
  }
  return {
    month,
    tripCount,
    freightIncome,
    totalExpense,
    profit: freightIncome - totalExpense,
    totalGiven,
  };
}
