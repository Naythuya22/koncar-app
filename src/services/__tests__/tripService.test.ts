import {
  addCashMovement,
  addExpense,
  categoryTotals,
  completeTrip,
  createTrip,
  deleteExpense,
  deleteTrip,
  ExpenseNotFoundError,
  getTripTotals,
  InvalidStatusTransitionError,
  listTrips,
  monthlySummary,
  startTrip,
  TripNotActiveError,
  TripNotFoundError,
  updateTripIncome,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function newRepo() {
  return new FakeRepository();
}

async function makeActiveTrip(repo: FakeRepository, overrides = {}) {
  const trip = await createTrip(repo, {
    name: 'ရန်ကုန် – မန္တလေး',
    driverName: 'ကိုအောင်',
    startDate: '2026-04-06',
    incomeUp: 850000,
    incomeDown: 620000,
    homeExtra: 100000,
    ...overrides,
  });
  await startTrip(repo, trip.id);
  return trip;
}

describe('createTrip', () => {
  it('creates a pending trip with zeroed income defaults', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    expect(trip.status).toBe('pending');
    expect(trip.incomeUp).toBe(0);
    expect(trip.incomeDown).toBe(0);
    expect(trip.homeExtra).toBe(0);
    expect(trip.id).toBeTruthy();
    expect(trip.createdAt).toBe(trip.updatedAt);
  });

  it('rejects negative or fractional kyat amounts', async () => {
    const repo = newRepo();
    await expect(
      createTrip(repo, {
        name: 'A – B',
        driverName: 'D',
        startDate: '2026-04-01',
        incomeUp: -1,
      }),
    ).rejects.toThrow(/integer/);
    await expect(
      createTrip(repo, {
        name: 'A – B',
        driverName: 'D',
        startDate: '2026-04-01',
        homeExtra: 100.5,
      }),
    ).rejects.toThrow(/integer/);
  });

  it('rejects an empty name', async () => {
    const repo = newRepo();
    await expect(
      createTrip(repo, { name: '  ', driverName: 'D', startDate: '2026-04-01' }),
    ).rejects.toThrow(/name/);
  });
});

describe('calculation rules', () => {
  it('computes freight, home money, expense, profit, and settlement per the Step 5 rules', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '09:00',
      type: 'road',
      leg: 'up',
      amount: 28000,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-08',
      time: '10:00',
      type: 'home_extra',
      leg: 'up',
      amount: 50000,
    });

    const totals = await getTripTotals(repo, trip.id);
    // freight (ကားခ) = 850000 + 620000 = 1470000 — home money is NOT income
    expect(totals.freightIncome).toBe(1470000);
    // home money = 100000 (trip) + 50000 (expense rows) = 150000
    expect(totals.homeExtra).toBe(150000);
    expect(totals.homeExtraTrip).toBe(100000);
    expect(totals.homeExtraExpenses).toBe(50000);
    // expense excludes home_extra rows: 85000 + 28000 = 113000
    expect(totals.totalExpense).toBe(113000);
    // profit = 1470000 - 113000
    expect(totals.profit).toBe(1357000);
    // no cash movements: given is home money only
    expect(totals.cashGiven).toBe(0);
    expect(totals.totalGiven).toBe(150000);
    // Step 5.1: the driver also holds the freight he collected
    // driverHeld = 150000 given + 1470000 freight
    expect(totals.driverHeld).toBe(1620000);
    // settlement = 1620000 held - 113000 spent - 0 returned
    expect(totals.settlement).toBe(1507000);
  });

  it('counts trip-level home_extra exactly once — as home money, not income', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    const totals = await getTripTotals(repo, trip.id);
    // freight = 850000 + 620000; the 100000 sits in home money exactly once.
    expect(totals.freightIncome).toBe(1470000);
    expect(totals.homeExtra).toBe(100000);
    expect(totals.totalExpense).toBe(0);
    expect(totals.profit).toBe(1470000);
    expect(totals.totalGiven).toBe(100000);
    // nothing spent or returned: the driver holds given + freight
    expect(totals.driverHeld).toBe(1570000);
    expect(totals.settlement).toBe(1570000);
  });

  it('counts a home_extra expense row exactly once — as ပေးငွေ, never as income or expense', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo, {
      incomeUp: 0,
      incomeDown: 0,
      homeExtra: 0,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'home_extra',
      leg: 'down',
      amount: 70000,
    });
    const totals = await getTripTotals(repo, trip.id);
    expect(totals.freightIncome).toBe(0);
    expect(totals.homeExtra).toBe(70000);
    expect(totals.totalGiven).toBe(70000);
    expect(totals.totalExpense).toBe(0);
    expect(totals.profit).toBe(0);
    // freight is 0, so driverHeld = totalGiven and the Step 5.1 settlement
    // reduces to the Step 4 formula: 70000 - 0 - 0
    expect(totals.driverHeld).toBe(70000);
    expect(totals.settlement).toBe(70000);
  });
});

describe('Step 5 + 5.1 totals semantics', () => {
  it('reproduces the owner MDY sample: profit -12,697,000, settlement -2,699,000', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'MDY',
      driverName: 'KMN',
      startDate: '2026-12-09',
      incomeUp: 0,
      incomeDown: 3525000,
      homeExtra: 0,
    });
    await startTrip(repo, trip.id);
    // Home money sent from home, recorded as home_extra rows: total 9,998,000
    for (const amount of [
      2000000, 1980000, 218000, 1000000, 1000000, 200000, 2000000, 1600000,
    ]) {
      await addExpense(repo, trip.id, {
        date: '2026-12-09',
        time: '20:57',
        type: 'home_extra',
        leg: 'down',
        amount,
      });
    }
    // Expenses by category (owner's screenshot): total 16,222,000
    const expenseRows = [
      { type: 'repair', amount: 6222000 },
      { type: 'road', amount: 3260000 },
      { type: 'food', amount: 2200000 },
      { type: 'fuel', amount: 2000000 },
      { type: 'driver_salary', amount: 1300000 },
      { type: 'truck_rent', amount: 1240000 },
    ] as const;
    for (const row of expenseRows) {
      await addExpense(repo, trip.id, {
        date: '2026-12-09',
        time: '21:00',
        type: row.type,
        leg: 'down',
        amount: row.amount,
      });
    }

    const totals = await getTripTotals(repo, trip.id);
    expect(totals.freightIncome).toBe(3525000);
    expect(totals.homeExtra).toBe(9998000);
    expect(totals.totalExpense).toBe(16222000);
    // profit = 3,525,000 - 16,222,000 (home money does not soften the loss)
    expect(totals.profit).toBe(-12697000);
    // Step 5.1: the driver holds given + the freight he collected
    // driverHeld = 9,998,000 + 3,525,000 = 13,523,000
    expect(totals.totalGiven).toBe(9998000);
    expect(totals.driverHeld).toBe(13523000);
    // settlement = 13,523,000 held - 16,222,000 spent - 0 returned
    expect(totals.totalReturned).toBe(0);
    expect(totals.settlement).toBe(-2699000);
  });

  it('settlement counts both ပေးငွေ sources plus the freight the driver collected', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo); // trip-level homeExtra 100000
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'home_extra',
      leg: 'up',
      amount: 50000,
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-04-07',
      time: '06:00',
      kind: 'given',
      amount: 200000,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '09:00',
      type: 'fuel',
      leg: 'up',
      amount: 80000,
    });

    const totals = await getTripTotals(repo, trip.id);
    expect(totals.homeExtra).toBe(150000);
    expect(totals.cashGiven).toBe(200000);
    expect(totals.totalGiven).toBe(350000);
    // driverHeld = 350000 given + 1470000 freight collected
    expect(totals.driverHeld).toBe(1820000);
    // settlement = 1820000 held - 80000 spent - 0 returned
    expect(totals.settlement).toBe(1820000 - 80000);
    // home money never leaks into freight or profit
    expect(totals.freightIncome).toBe(1470000);
    expect(totals.profit).toBe(1470000 - 80000);
  });
});

describe('status transitions', () => {
  it('allows pending -> active -> completed', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    const started = await startTrip(repo, trip.id);
    expect(started.status).toBe('active');
    const completed = await completeTrip(repo, trip.id);
    expect(completed.status).toBe('completed');
  });

  it('rejects pending -> completed', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    await expect(completeTrip(repo, trip.id)).rejects.toBeInstanceOf(
      InvalidStatusTransitionError,
    );
  });

  it('rejects starting an already active or completed trip', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    await expect(startTrip(repo, trip.id)).rejects.toBeInstanceOf(
      InvalidStatusTransitionError,
    );
    await completeTrip(repo, trip.id);
    await expect(startTrip(repo, trip.id)).rejects.toBeInstanceOf(
      InvalidStatusTransitionError,
    );
    await expect(completeTrip(repo, trip.id)).rejects.toBeInstanceOf(
      InvalidStatusTransitionError,
    );
  });

  it('rejects adding records to a pending or completed trip', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    const expenseInput = {
      date: '2026-04-02',
      time: '08:00',
      type: 'fuel' as const,
      leg: 'up' as const,
      amount: 1000,
    };
    await expect(addExpense(repo, trip.id, expenseInput)).rejects.toBeInstanceOf(
      TripNotActiveError,
    );
    await startTrip(repo, trip.id);
    await completeTrip(repo, trip.id);
    await expect(addExpense(repo, trip.id, expenseInput)).rejects.toBeInstanceOf(
      TripNotActiveError,
    );
  });

  it('throws TripNotFoundError for unknown trips', async () => {
    const repo = newRepo();
    await expect(getTripTotals(repo, 'nope')).rejects.toBeInstanceOf(
      TripNotFoundError,
    );
    await expect(startTrip(repo, 'nope')).rejects.toBeInstanceOf(
      TripNotFoundError,
    );
  });
});

describe('addExpense validation', () => {
  it('rejects zero, negative, and fractional amounts', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    for (const amount of [0, -5000, 100.5]) {
      await expect(
        addExpense(repo, trip.id, {
          date: '2026-04-07',
          time: '08:00',
          type: 'fuel',
          leg: 'up',
          amount,
        }),
      ).rejects.toThrow(/positive integer/);
    }
  });
});

describe('updateTripIncome and updated_at', () => {
  it('updates income fields and totals', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    const updated = await updateTripIncome(repo, trip.id, {
      incomeUp: 900000,
      incomeDown: 620000,
      homeExtra: 100000,
    });
    expect(updated.incomeUp).toBe(900000);
    const totals = await getTripTotals(repo, trip.id);
    // freight = 900000 + 620000; home money stays its own figure
    expect(totals.freightIncome).toBe(1520000);
    expect(totals.homeExtra).toBe(100000);
  });

  it('bumps updated_at on every write', async () => {
    const repo = newRepo();
    const trip = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    await sleep(10);
    const started = await startTrip(repo, trip.id);
    expect(started.updatedAt > trip.updatedAt).toBe(true);
    const stored = await repo.getTripById(trip.id);
    expect(stored?.updatedAt).toBe(started.updatedAt);

    await sleep(10);
    const updated = await updateTripIncome(repo, trip.id, {
      incomeUp: 1,
      incomeDown: 2,
      homeExtra: 3,
    });
    expect(updated.updatedAt > started.updatedAt).toBe(true);
  });
});

describe('deletes', () => {
  it('deleteExpense removes the row and restores totals', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    const expense = await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    expect((await getTripTotals(repo, trip.id)).totalExpense).toBe(85000);
    await deleteExpense(repo, expense.id);
    const totals = await getTripTotals(repo, trip.id);
    expect(totals.totalExpense).toBe(0);
    // profit = freight 1470000 - 0 (home money is not part of profit)
    expect(totals.profit).toBe(1470000);
  });

  it('deleteExpense throws for an unknown expense', async () => {
    const repo = newRepo();
    await expect(deleteExpense(repo, 'nope')).rejects.toBeInstanceOf(
      ExpenseNotFoundError,
    );
  });

  it('deleteTrip removes the trip and all of its expenses', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    await deleteTrip(repo, trip.id);
    await expect(getTripTotals(repo, trip.id)).rejects.toBeInstanceOf(
      TripNotFoundError,
    );
    expect(await categoryTotals(repo)).toEqual({});
    expect(await listTrips(repo)).toEqual([]);
  });
});

describe('categoryTotals', () => {
  it('groups expenses by category, excludes home_extra, and scopes by trip', async () => {
    const repo = newRepo();
    const a = await makeActiveTrip(repo);
    const b = await makeActiveTrip(repo, { name: 'B trip' });
    await addExpense(repo, a.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    await addExpense(repo, a.id, {
      date: '2026-04-07',
      time: '09:00',
      type: 'fuel',
      leg: 'down',
      amount: 15000,
    });
    await addExpense(repo, a.id, {
      date: '2026-04-07',
      time: '10:00',
      type: 'home_extra',
      leg: 'up',
      amount: 99999,
    });
    await addExpense(repo, b.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'repair',
      leg: 'up',
      amount: 180000,
    });

    expect(await categoryTotals(repo, a.id)).toEqual({ fuel: 100000 });
    expect(await categoryTotals(repo)).toEqual({
      fuel: 100000,
      repair: 180000,
    });
  });
});

describe('monthlySummary', () => {
  it('summarizes trips starting in the given month only', async () => {
    const repo = newRepo();
    const april = await makeActiveTrip(repo);
    await addExpense(repo, april.id, {
      date: '2026-04-07',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 70000,
    });
    await makeActiveTrip(repo, { name: 'March trip', startDate: '2026-03-28' });

    const summary = await monthlySummary(repo, '2026-04');
    expect(summary.tripCount).toBe(1);
    // freight only: 850000 + 620000 (home money is not income)
    expect(summary.freightIncome).toBe(1470000);
    expect(summary.totalExpense).toBe(70000);
    expect(summary.profit).toBe(1400000);
    // ပေးငွေ for the month: the trip's home money (trip-level 100000)
    expect(summary.totalGiven).toBe(100000);

    const march = await monthlySummary(repo, '2026-03');
    expect(march.tripCount).toBe(1);
    expect(march.profit).toBe(1470000);
    expect(march.totalGiven).toBe(100000);

    const may = await monthlySummary(repo, '2026-05');
    expect(may.tripCount).toBe(0);
    expect(may.profit).toBe(0);
    expect(may.totalGiven).toBe(0);
  });
});

describe('listTrips', () => {
  it('returns trips newest first, each with totals', async () => {
    const repo = newRepo();
    const first = await createTrip(repo, {
      name: 'First',
      driverName: 'D',
      startDate: '2026-04-01',
      incomeUp: 1000,
    });
    await sleep(10);
    await createTrip(repo, {
      name: 'Second',
      driverName: 'D',
      startDate: '2026-04-02',
      incomeUp: 2000,
    });
    const summaries = await listTrips(repo);
    expect(summaries.map((s) => s.trip.name)).toEqual(['Second', 'First']);
    expect(summaries[1].trip.id).toBe(first.id);
    expect(summaries[1].totals.freightIncome).toBe(1000);
    expect(summaries[0].totals.profit).toBe(2000);
  });
});
