import { FakeRepository } from '../../services/__tests__/fakeRepository';
import {
  createTrip,
  listCashMovements,
  listExpenses,
  startTrip,
} from '../../services/tripService';
import {
  buildChatRequestBody,
  parseChatResponse,
  parseModelsResponse,
  type ChatMessage,
} from '../agentClient';
import {
  AGENT_TOOLS,
  attemptToolCall,
  confirmPendingWrite,
  formatPendingWriteSummary,
  isWriteTool,
  planToolCall,
  type AgentToolCall,
} from '../agentTools';

/** An active trip the agent can write to, plus its id. */
async function seedActiveTrip(repo: FakeRepository): Promise<string> {
  const trip = await createTrip(repo, {
    name: 'MDY',
    driverName: 'KMN',
    startDate: '2026-12-10',
    incomeDown: 3525000,
  });
  await startTrip(repo, trip.id);
  return trip.id;
}

describe('planToolCall — mapping model calls to service calls', () => {
  it('classifies the four tools: two reads, two writes', () => {
    expect(isWriteTool('addExpense')).toBe(true);
    expect(isWriteTool('addCashMovement')).toBe(true);
    expect(isWriteTool('listTrips')).toBe(false);
    expect(isWriteTool('getTripTotals')).toBe(false);
    expect(AGENT_TOOLS.map((t) => t.function.name)).toEqual([
      'listTrips',
      'getTripTotals',
      'addExpense',
      'addCashMovement',
    ]);
  });

  it('normalises an addExpense call into a service input', () => {
    const plan = planToolCall({
      id: 'call-1',
      name: 'addExpense',
      arguments: {
        tripId: 'trip-1',
        type: 'fuel',
        leg: 'down',
        amount: 50000,
        date: '2026-12-10',
        note: 'diesel',
      },
    });
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') {
      expect(plan.pending.tripId).toBe('trip-1');
      expect(plan.pending.expense).toMatchObject({
        type: 'fuel',
        leg: 'down',
        amount: 50000,
        date: '2026-12-10',
        note: 'diesel',
      });
    }
  });

  it('rejects bad write arguments instead of planning them', () => {
    const badCalls: AgentToolCall[] = [
      { id: 'a', name: 'addExpense', arguments: { tripId: 't', type: 'fuel', amount: -5 } },
      { id: 'b', name: 'addExpense', arguments: { tripId: 't', type: 'nope', amount: 100 } },
      { id: 'c', name: 'addExpense', arguments: { type: 'fuel', amount: 100 } },
      { id: 'd', name: 'addCashMovement', arguments: { tripId: 't', kind: 'lent', amount: 100 } },
      { id: 'e', name: 'addCashMovement', arguments: { tripId: 't', kind: 'given', amount: 1.5 } },
      { id: 'f', name: 'teleport', arguments: {} },
    ];
    for (const call of badCalls) {
      expect(() => planToolCall(call)).toThrow();
    }
  });
});

describe('confirmation gating — a write NEVER executes without confirmation', () => {
  it('attemptToolCall on addExpense returns a pending write and stores nothing', async () => {
    const repo = new FakeRepository();
    const tripId = await seedActiveTrip(repo);

    const attempt = await attemptToolCall(repo, {
      id: 'call-9',
      name: 'addExpense',
      arguments: {
        tripId,
        type: 'fuel',
        leg: 'up',
        amount: 85000,
        date: '2026-12-10',
        note: 'diesel',
      },
    });

    expect(attempt.status).toBe('needs_confirmation');
    // The gate: storage is untouched.
    expect(await listExpenses(repo, tripId)).toEqual([]);

    // Only the explicit confirm path writes.
    if (attempt.status === 'needs_confirmation') {
      const result = await confirmPendingWrite(repo, attempt.pending);
      expect(result).toContain('"saved":"expense"');
    }
    const expenses = await listExpenses(repo, tripId);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ type: 'fuel', amount: 85000 });
  });

  it('attemptToolCall on addCashMovement is gated the same way', async () => {
    const repo = new FakeRepository();
    const tripId = await seedActiveTrip(repo);

    const attempt = await attemptToolCall(repo, {
      id: 'call-10',
      name: 'addCashMovement',
      arguments: { tripId, kind: 'given', amount: 3000000, date: '2026-12-10' },
    });

    expect(attempt.status).toBe('needs_confirmation');
    expect(await listCashMovements(repo, tripId)).toEqual([]);

    if (attempt.status === 'needs_confirmation') {
      await confirmPendingWrite(repo, attempt.pending);
    }
    const movements = await listCashMovements(repo, tripId);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ kind: 'given', amount: 3000000 });
  });

  it('a discarded pending write (owner taps cancel) leaves storage untouched', async () => {
    const repo = new FakeRepository();
    const tripId = await seedActiveTrip(repo);
    const attempt = await attemptToolCall(repo, {
      id: 'call-11',
      name: 'addExpense',
      arguments: { tripId, type: 'food', amount: 15000 },
    });
    expect(attempt.status).toBe('needs_confirmation');
    // Cancel path = confirmPendingWrite is simply never called.
    expect(await listExpenses(repo, tripId)).toEqual([]);
  });

  it('confirming a write against a non-active trip surfaces the service error', async () => {
    const repo = new FakeRepository();
    const trip = await createTrip(repo, {
      name: 'MDY',
      driverName: 'KMN',
      startDate: '2026-12-10',
    });
    // Trip stays 'pending' — addExpense must refuse.
    const attempt = await attemptToolCall(repo, {
      id: 'call-12',
      name: 'addExpense',
      arguments: { tripId: trip.id, type: 'fuel', amount: 1000 },
    });
    expect(attempt.status).toBe('needs_confirmation');
    if (attempt.status === 'needs_confirmation') {
      await expect(
        confirmPendingWrite(repo, attempt.pending),
      ).rejects.toThrow('not active');
    }
    expect(await listExpenses(repo, trip.id)).toEqual([]);
  });
});

describe('read tools execute directly through the service layer', () => {
  it('listTrips returns trips with totals as JSON', async () => {
    const repo = new FakeRepository();
    const tripId = await seedActiveTrip(repo);
    const attempt = await attemptToolCall(repo, {
      id: 'call-20',
      name: 'listTrips',
      arguments: {},
    });
    expect(attempt.status).toBe('done');
    if (attempt.status === 'done') {
      const parsed = JSON.parse(attempt.result) as Record<string, unknown>[];
      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe(tripId);
      expect(parsed[0].freightIncome).toBe(3525000);
    }
  });

  it('getTripTotals for a missing trip comes back as an error result, not a throw', async () => {
    const repo = new FakeRepository();
    const attempt = await attemptToolCall(repo, {
      id: 'call-21',
      name: 'getTripTotals',
      arguments: { tripId: 'no-such-trip' },
    });
    expect(attempt.status).toBe('error');
  });
});

describe('confirmation card summary (Burmese)', () => {
  it('shows exactly what will be saved for an expense', () => {
    const plan = planToolCall({
      id: 'call-30',
      name: 'addExpense',
      arguments: {
        tripId: 'trip-1',
        type: 'fuel',
        leg: 'down',
        amount: 150000,
        date: '2026-12-10',
        note: 'diesel',
      },
    });
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') {
      const summary = formatPendingWriteSummary(plan.pending, 'MDY');
      expect(summary).toContain('ခရီးစဉ်: MDY');
      expect(summary).toContain('ဆီဖိုး');
      expect(summary).toContain('150,000 ကျပ်');
      expect(summary).toContain('2026-12-10');
      expect(summary).toContain('diesel');
    }
  });

  it('shows exactly what will be saved for a cash movement', () => {
    const plan = planToolCall({
      id: 'call-31',
      name: 'addCashMovement',
      arguments: { tripId: 'trip-1', kind: 'returned', amount: 250000 },
    });
    expect(plan.kind).toBe('write');
    if (plan.kind === 'write') {
      const summary = formatPendingWriteSummary(plan.pending, 'MDY');
      expect(summary).toContain('ပြန်အမ်း');
      expect(summary).toContain('250,000 ကျပ်');
    }
  });
});

describe('agentClient — OpenAI-shape request/response parsing', () => {
  it('builds a chat request with tools and auto tool_choice', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: 'မင်္ဂလာပါ' }];
    const body = buildChatRequestBody({
      model: 'deepseek-chat',
      messages,
      tools: AGENT_TOOLS,
    });
    expect(body.model).toBe('deepseek-chat');
    expect(body.messages).toEqual(messages);
    expect(body.tool_choice).toBe('auto');
    expect(body.tools).toBe(AGENT_TOOLS);
  });

  it('parses an assistant tool_calls response', () => {
    const parsed = parseChatResponse({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: 'call-x',
                type: 'function',
                function: {
                  name: 'addExpense',
                  arguments: '{"tripId":"t1","type":"fuel","amount":50000}',
                },
              },
            ],
          },
        },
      ],
    });
    expect(parsed.content).toBeNull();
    expect(parsed.toolCalls).toEqual([
      {
        id: 'call-x',
        name: 'addExpense',
        arguments: { tripId: 't1', type: 'fuel', amount: 50000 },
      },
    ]);
  });

  it('parses a plain text response and a models list', () => {
    const parsed = parseChatResponse({
      choices: [{ message: { content: 'ဟုတ်ကဲ့' } }],
    });
    expect(parsed.content).toBe('ဟုတ်ကဲ့');
    expect(parsed.toolCalls).toEqual([]);
    expect(
      parseModelsResponse({ data: [{ id: 'a' }, { id: 'b' }, { nope: 1 }] }),
    ).toEqual(['a', 'b']);
  });
});
