import {
  CASH_MOVEMENT_KIND_LABELS,
  EXPENSE_LEG_LABELS,
  EXPENSE_TYPES,
  EXPENSE_TYPE_LABELS,
  type CashMovementKind,
  type ExpenseLeg,
  type ExpenseType,
} from '../constants';
import type { KoncarRepository } from '../data/repository';
import {
  addCashMovement,
  addExpense,
  getTripTotals,
  listTrips as listTripSummaries,
  type AddCashMovementInput,
  type AddExpenseInput,
} from '../services/tripService';
import { formatKyat, nowTimeString, todayString } from '../utils/format';
import type { ToolDefinition } from './agentClient';

/**
 * Agent tools (Step 6) — the ONLY bridge between the AI model and the app's
 * data. The model never touches the database; every tool maps onto the
 * existing service layer (tripService), exactly like the UI does.
 *
 * Confirmation gating (the safety rule): a model response can only ever
 * produce a *plan*. `attemptToolCall` executes READ tools immediately, but
 * for WRITE tools (addExpense / addCashMovement) it returns a PendingWrite
 * and executes NOTHING. The single function that can run a write is
 * `confirmPendingWrite`, which the UI calls only after the owner taps the
 * confirm button on the Burmese confirmation card. There is no other path
 * from a tool call to a write — that is what the unit tests pin down.
 */

export interface AgentToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export class AgentToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentToolError';
  }
}

export const READ_TOOL_NAMES = ['listTrips', 'getTripTotals'] as const;
export const WRITE_TOOL_NAMES = ['addExpense', 'addCashMovement'] as const;

export type WriteToolName = (typeof WRITE_TOOL_NAMES)[number];

export function isWriteTool(name: string): name is WriteToolName {
  return (WRITE_TOOL_NAMES as readonly string[]).includes(name);
}

/** A validated write that is waiting for the owner's confirmation tap. */
export interface PendingWrite {
  callId: string;
  toolName: WriteToolName;
  tripId: string;
  /** Present when toolName === 'addExpense'. */
  expense?: AddExpenseInput;
  /** Present when toolName === 'addCashMovement'. */
  cashMovement?: AddCashMovementInput;
}

export type ToolPlan =
  | { kind: 'read'; call: AgentToolCall }
  | { kind: 'write'; pending: PendingWrite };

export type ToolAttempt =
  | { status: 'done'; callId: string; result: string }
  | { status: 'needs_confirmation'; pending: PendingWrite }
  | { status: 'error'; callId: string; message: string };

// ---------------------------------------------------------------------------
// Tool definitions sent to the model (OpenAI function-calling shape).
// ---------------------------------------------------------------------------

const EXPENSE_TYPE_VALUES = EXPENSE_TYPES.map((t) => t.value);

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'listTrips',
      description:
        'List all trips with their ids, names, drivers, statuses and money totals. Call this first whenever you need a trip id or an overview.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTripTotals',
      description:
        'Get the full money totals (freight income, expenses, profit, given money, settlement) for one trip.',
      parameters: {
        type: 'object',
        properties: {
          tripId: {
            type: 'string',
            description: 'The trip id, as returned by listTrips.',
          },
        },
        required: ['tripId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'addExpense',
      description:
        'Record one expense (or a home_extra home-money entry) on an ACTIVE trip. The owner must confirm before anything is saved; the app handles that confirmation.',
      parameters: {
        type: 'object',
        properties: {
          tripId: { type: 'string', description: 'Trip id from listTrips.' },
          type: {
            type: 'string',
            enum: EXPENSE_TYPE_VALUES,
            description: 'Expense category.',
          },
          leg: {
            type: 'string',
            enum: ['up', 'down'],
            description: 'up = အတက်ခရီး, down = အဆင်းခရီး.',
          },
          amount: {
            type: 'integer',
            description: 'Amount in kyat, a positive integer.',
          },
          date: {
            type: 'string',
            description: 'YYYY-MM-DD. Omit for today.',
          },
          note: { type: 'string', description: 'Optional note.' },
        },
        required: ['tripId', 'type', 'amount'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'addCashMovement',
      description:
        "Record cash handed to the driver (kind 'given': advance or top-up) or handed back by the driver (kind 'returned') on an ACTIVE trip. The owner must confirm before anything is saved; the app handles that confirmation.",
      parameters: {
        type: 'object',
        properties: {
          tripId: { type: 'string', description: 'Trip id from listTrips.' },
          kind: {
            type: 'string',
            enum: ['given', 'returned'],
            description: "given = ပေး, returned = ပြန်အမ်း.",
          },
          amount: {
            type: 'integer',
            description: 'Amount in kyat, a positive integer.',
          },
          date: {
            type: 'string',
            description: 'YYYY-MM-DD. Omit for today.',
          },
          note: { type: 'string', description: 'Optional note.' },
        },
        required: ['tripId', 'kind', 'amount'],
        additionalProperties: false,
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Argument validation / normalisation (pure).
// ---------------------------------------------------------------------------

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function requireTripId(args: Record<string, unknown>): string {
  const value = args.tripId;
  if (typeof value !== 'string' || !value) {
    throw new AgentToolError('tripId is required');
  }
  return value;
}

function requireAmount(args: Record<string, unknown>): number {
  const value = args.amount;
  const amount =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : NaN;
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AgentToolError('amount must be a positive integer (kyat)');
  }
  return amount;
}

function optionalDate(args: Record<string, unknown>): string {
  const value = args.date;
  if (value === undefined || value === null || value === '') {
    return todayString();
  }
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    throw new AgentToolError('date must be YYYY-MM-DD');
  }
  return value;
}

function optionalNote(args: Record<string, unknown>): string {
  const value = args.note;
  return typeof value === 'string' ? value : '';
}

function normalizeExpense(call: AgentToolCall): AddExpenseInput {
  const args = call.arguments;
  const type = args.type;
  if (
    typeof type !== 'string' ||
    !EXPENSE_TYPE_VALUES.includes(type as ExpenseType)
  ) {
    throw new AgentToolError(`unknown expense type: ${String(type)}`);
  }
  const legRaw = args.leg;
  const leg: ExpenseLeg = legRaw === 'down' ? 'down' : 'up';
  if (legRaw !== undefined && legRaw !== 'up' && legRaw !== 'down') {
    throw new AgentToolError(`unknown leg: ${String(legRaw)}`);
  }
  return {
    date: optionalDate(args),
    time: nowTimeString(),
    type: type as ExpenseType,
    leg,
    amount: requireAmount(args),
    note: optionalNote(args),
  };
}

function normalizeCashMovement(call: AgentToolCall): AddCashMovementInput {
  const args = call.arguments;
  const kind = args.kind;
  if (kind !== 'given' && kind !== 'returned') {
    throw new AgentToolError(`unknown cash movement kind: ${String(kind)}`);
  }
  return {
    date: optionalDate(args),
    time: nowTimeString(),
    kind: kind as CashMovementKind,
    amount: requireAmount(args),
    note: optionalNote(args),
  };
}

/**
 * Turn a raw model tool call into a plan. Pure — validates and normalises
 * arguments but executes nothing and touches no storage.
 */
export function planToolCall(call: AgentToolCall): ToolPlan {
  if (call.name === 'addExpense') {
    return {
      kind: 'write',
      pending: {
        callId: call.id,
        toolName: 'addExpense',
        tripId: requireTripId(call.arguments),
        expense: normalizeExpense(call),
      },
    };
  }
  if (call.name === 'addCashMovement') {
    return {
      kind: 'write',
      pending: {
        callId: call.id,
        toolName: 'addCashMovement',
        tripId: requireTripId(call.arguments),
        cashMovement: normalizeCashMovement(call),
      },
    };
  }
  if ((READ_TOOL_NAMES as readonly string[]).includes(call.name)) {
    return { kind: 'read', call };
  }
  throw new AgentToolError(`unknown tool: ${call.name}`);
}

// ---------------------------------------------------------------------------
// Execution. Reads run here; writes run ONLY in confirmPendingWrite.
// ---------------------------------------------------------------------------

async function executeReadTool(
  repo: KoncarRepository,
  call: AgentToolCall,
): Promise<string> {
  if (call.name === 'listTrips') {
    const summaries = await listTripSummaries(repo);
    return JSON.stringify(
      summaries.map(({ trip, totals }) => ({
        id: trip.id,
        name: trip.name,
        driverName: trip.driverName,
        startDate: trip.startDate,
        status: trip.status,
        note: trip.note,
        freightIncome: totals.freightIncome,
        totalExpense: totals.totalExpense,
        profit: totals.profit,
        totalGiven: totals.totalGiven,
        totalReturned: totals.totalReturned,
        settlement: totals.settlement,
      })),
    );
  }
  if (call.name === 'getTripTotals') {
    const tripId = requireTripId(call.arguments);
    const totals = await getTripTotals(repo, tripId);
    return JSON.stringify({ tripId, ...totals });
  }
  throw new AgentToolError(`unknown tool: ${call.name}`);
}

/**
 * Attempt one tool call from the model. READ tools execute and return their
 * result. WRITE tools are validated and returned as a PendingWrite —
 * **nothing is written to storage by this function, ever.** Service-layer
 * failures (unknown trip, trip not active, …) come back as an error result
 * the model can relay, not as a throw.
 */
export async function attemptToolCall(
  repo: KoncarRepository,
  call: AgentToolCall,
): Promise<ToolAttempt> {
  let plan: ToolPlan;
  try {
    plan = planToolCall(call);
  } catch (e) {
    return {
      status: 'error',
      callId: call.id,
      message: e instanceof Error ? e.message : 'invalid tool call',
    };
  }
  if (plan.kind === 'write') {
    return { status: 'needs_confirmation', pending: plan.pending };
  }
  try {
    const result = await executeReadTool(repo, plan.call);
    return { status: 'done', callId: call.id, result };
  } catch (e) {
    return {
      status: 'error',
      callId: call.id,
      message: e instanceof Error ? e.message : 'tool failed',
    };
  }
}

/**
 * THE write path — the only function in the agent layer that saves data.
 * The UI calls this exclusively from the confirmation card's confirm
 * button, after the owner has seen exactly what will be saved.
 */
export async function confirmPendingWrite(
  repo: KoncarRepository,
  pending: PendingWrite,
): Promise<string> {
  if (pending.toolName === 'addExpense' && pending.expense) {
    const saved = await addExpense(repo, pending.tripId, pending.expense);
    return JSON.stringify({ saved: 'expense', ...saved });
  }
  if (pending.toolName === 'addCashMovement' && pending.cashMovement) {
    const saved = await addCashMovement(
      repo,
      pending.tripId,
      pending.cashMovement,
    );
    return JSON.stringify({ saved: 'cashMovement', ...saved });
  }
  throw new AgentToolError('pending write is incomplete');
}

// ---------------------------------------------------------------------------
// Burmese confirmation-card text.
// ---------------------------------------------------------------------------

/**
 * The exact Burmese summary shown on the confirmation card — what will be
 * saved, nothing more and nothing less.
 */
export function formatPendingWriteSummary(
  pending: PendingWrite,
  tripName: string,
): string {
  const lines: string[] = [`ခရီးစဉ်: ${tripName}`];
  if (pending.toolName === 'addExpense' && pending.expense) {
    const e = pending.expense;
    lines.push(`အမျိုးအစား: ${EXPENSE_TYPE_LABELS[e.type]}`);
    lines.push(`ခရီး: ${EXPENSE_LEG_LABELS[e.leg]}`);
    lines.push(`ငွေပမာဏ: ${formatKyat(e.amount)} ကျပ်`);
    lines.push(`ရက်စွဲ: ${e.date}`);
    if (e.note) {
      lines.push(`မှတ်ချက်: ${e.note}`);
    }
  } else if (pending.toolName === 'addCashMovement' && pending.cashMovement) {
    const m = pending.cashMovement;
    lines.push(`အမျိုးအစား: ငွေ${CASH_MOVEMENT_KIND_LABELS[m.kind]}`);
    lines.push(`ငွေပမာဏ: ${formatKyat(m.amount)} ကျပ်`);
    lines.push(`ရက်စွဲ: ${m.date}`);
    if (m.note) {
      lines.push(`မှတ်ချက်: ${m.note}`);
    }
  }
  return lines.join('\n');
}

/** Burmese system prompt for the agent. */
export const AGENT_SYSTEM_PROMPT = `သင်သည် "ကုန်ကားစာရင်း" app ၏ AI လက်ထောက် ဖြစ်သည်။ app ပိုင်ရှင်နှင့် မြန်မာဘာသာဖြင့်သာ ပြောဆိုပါ။

စည်းကမ်းများ:
- ခရီးစဉ်နှင့် ငွေစာရင်းအချက်အလက်များကို tool များဖြင့်သာ ရယူပါ။ ဂဏန်းများကို ကိုယ်တိုင် မတီထွင်ပါနှင့်၊ tool ရလဒ်ထဲက ဂဏန်းအတိုင်းသာ ပြန်ပြောပါ။
- ခရီးစဉ် id လိုအပ်လျှင် အရင် listTrips ကို ခေါ်ပါ။
- ကုန်ကျစရိတ် သို့မဟုတ် ငွေပေး/ပြန်အမ်း မှတ်တမ်းအသစ် ထည့်ရန် addExpense / addCashMovement tool ကို ခေါ်ပါ။ tool ခေါ်ပြီးနောက် app က ပိုင်ရှင်ထံ အတည်ပြုချက် တောင်းမည် ဖြစ်ကြောင်း၊ အတည်ပြုပြီးမှ သိမ်းမည် ဖြစ်ကြောင်း ရှင်းပြပါ။ သိမ်းပြီးပြီဟု အတည်မပြုရသေးခင် မပြောပါနှင့်။
- ငွေပမာဏများကို ကျပ်ဖြင့်၊ ထောင်ခြား ကော်မာဖြင့် ပြပါ (ဥပမာ 150,000 ကျပ်)။
- အချက်အလက် မလုံလောက်လျှင် (ဥပမာ ဘယ်ခရီးစဉ်လဲ၊ ဘယ်လောက်လဲ မသိလျှင်) မခန့်မှန်းဘဲ ပိုင်ရှင်ကို ပြန်မေးပါ။
- အဖြေများကို တိုတိုရှင်းရှင်း ပြောပါ။`;
