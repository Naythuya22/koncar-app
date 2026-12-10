/**
 * Core domain types for ကုန်ကားစာရင်း (koncar).
 * All money amounts are integer kyat — never floats.
 * Category/status/leg unions come from src/constants.ts (single source).
 */
import type {
  CashMovementKind,
  ExpenseLeg,
  ExpenseType,
  TripStatus,
} from '../constants';

export type { CashMovementKind, ExpenseLeg, ExpenseType, TripStatus };

export interface Trip {
  id: string;
  name: string;
  driverName: string;
  /** YYYY-MM-DD */
  startDate: string;
  status: TripStatus;
  /** Trip-level income: အတက်ကုန် (integer kyat) */
  incomeUp: number;
  /** Trip-level income: အဆင်းကုန် (integer kyat) */
  incomeDown: number;
  /** Trip-level home money: အိမ်ကထပ်ပေး (integer kyat). NOT income — it
   *  counts toward the trip's ပေးငွေ (totalGiven) in the settlement.
   *  Expense rows of type 'home_extra' are a separate, additional home-money
   *  source — the two are summed, each counted exactly once. */
  homeExtra: number;
  homeExtraNote: string;
  /**
   * General free-text note for the whole trip (Step 6, schema v3).
   * Distinct from homeExtraNote, which belongs to the home-money amount.
   * Databases migrated from v1/v2 get '' here.
   */
  note: string;
  /** ISO timestamp */
  createdAt: string;
  /** ISO timestamp, bumped on every write */
  updatedAt: string;
}

export interface Expense {
  id: string;
  tripId: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) */
  time: string;
  type: ExpenseType;
  leg: ExpenseLeg;
  /** Integer kyat, > 0 */
  amount: number;
  note: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * One driver cash movement (Step 4). 'given' = owner → driver cash (advance
 * at departure + top-ups on the road); 'returned' = driver → owner unspent
 * cash handed back. Kept separate from expenses: money handed over is not
 * money spent — the settlement check compares the two.
 */
export interface CashMovement {
  id: string;
  tripId: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM (24h) */
  time: string;
  kind: CashMovementKind;
  /** Integer kyat, > 0 */
  amount: number;
  note: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A standalone free memo (Step 6, schema v3) — the မှတ်စု tab. Unrelated to
 * trips and money; just something the owner wants to remember.
 */
export interface Note {
  id: string;
  title: string;
  body: string;
  /** ISO timestamp */
  createdAt: string;
  /** ISO timestamp, bumped on every write */
  updatedAt: string;
}
