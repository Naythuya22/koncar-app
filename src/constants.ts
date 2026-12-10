/**
 * Shared constants — the single source of truth for expense categories, trip
 * statuses, and legs. UI, services, and tests all import from here; never
 * scatter the raw string literals per file. To add a category later, add one
 * entry to EXPENSE_TYPES and everything else follows.
 */

export const EXPENSE_TYPES = [
  { value: 'fuel', label: 'ဆီဖိုး', icon: '⛽' },
  { value: 'road', label: 'လမ်းကြေး', icon: '🛣️' },
  { value: 'gate', label: 'ဂိတ်ကြေး', icon: '🚪' },
  { value: 'food', label: 'စားစရိတ်', icon: '🍚' },
  { value: 'repair', label: 'ကားပြင်', icon: '🔧' },
  { value: 'driver_salary', label: 'မောင်းကြေး', icon: '👨‍✈️' },
  { value: 'truck_rent', label: 'ကားဆွဲခ', icon: '🚛' },
  { value: 'bonus', label: 'ဘောနပ်စ်', icon: '🎁' },
  { value: 'misc', label: 'အခြား', icon: '📦' },
  { value: 'home_extra', label: 'အိမ်ကထပ်ပေး', icon: '🏠' },
] as const;

export type ExpenseType = (typeof EXPENSE_TYPES)[number]['value'];

/**
 * The expense-row type for home money (အိမ်ကထပ်ပေး): not an expense and not
 * income — in the totals it counts toward ပေးငွေ (totalGiven), never toward
 * freight income (Step 5).
 */
export const HOME_EXTRA_TYPE: ExpenseType = 'home_extra';

export const EXPENSE_TYPE_LABELS: Record<ExpenseType, string> = Object.fromEntries(
  EXPENSE_TYPES.map((t) => [t.value, t.label]),
) as Record<ExpenseType, string>;

export const EXPENSE_TYPE_ICONS: Record<ExpenseType, string> = Object.fromEntries(
  EXPENSE_TYPES.map((t) => [t.value, t.icon]),
) as Record<ExpenseType, string>;

export const TRIP_STATUSES = ['pending', 'active', 'completed'] as const;

export type TripStatus = (typeof TRIP_STATUSES)[number];

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  pending: 'စတင်ရန်အသင့်',
  active: 'သွားနေဆဲ',
  completed: 'ပြီးဆုံး',
};

export const EXPENSE_LEGS = ['up', 'down'] as const;

export type ExpenseLeg = (typeof EXPENSE_LEGS)[number];

export const EXPENSE_LEG_LABELS: Record<ExpenseLeg, string> = {
  up: 'အတက်ခရီး',
  down: 'အဆင်းခရီး',
};

/**
 * Driver cash movements (ငွေစာရင်း) — Step 4. 'given' is cash the owner hands
 * the driver (advance + top-ups); 'returned' is unspent cash the driver hands
 * back. Settlement per trip = given − expenses − returned.
 */
export const CASH_MOVEMENT_KINDS = [
  { value: 'given', label: 'ပေး', icon: '💸' },
  { value: 'returned', label: 'ပြန်အမ်း', icon: '↩️' },
] as const;

export type CashMovementKind = (typeof CASH_MOVEMENT_KINDS)[number]['value'];

export const CASH_MOVEMENT_KIND_LABELS: Record<CashMovementKind, string> =
  Object.fromEntries(
    CASH_MOVEMENT_KINDS.map((k) => [k.value, k.label]),
  ) as Record<CashMovementKind, string>;

export const CASH_MOVEMENT_KIND_ICONS: Record<CashMovementKind, string> =
  Object.fromEntries(
    CASH_MOVEMENT_KINDS.map((k) => [k.value, k.icon]),
  ) as Record<CashMovementKind, string>;
