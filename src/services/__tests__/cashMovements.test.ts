import {
  CashMovementNotFoundError,
  TripNotActiveError,
  TripNotFoundError,
  addCashMovement,
  addExpense,
  completeTrip,
  createTrip,
  deleteCashMovement,
  deleteTrip,
  getTripTotals,
  listCashMovements,
  startTrip,
  type TripTotals,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

/** An active trip ready to take records. */
async function activeTrip(repo: FakeRepository) {
  const trip = await createTrip(repo, {
    name: 'Yangon – Mandalay',
    driverName: 'Ko Aung',
    startDate: '2026-12-09',
    incomeUp: 850000,
    incomeDown: 620000,
  });
  await startTrip(repo, trip.id);
  return trip;
}

async function spend(
  repo: FakeRepository,
  tripId: string,
  amount: number,
): Promise<void> {
  await addExpense(repo, tripId, {
    date: '2026-12-09',
    time: '10:00',
    type: 'fuel',
    leg: 'up',
    amount,
  });
}

async function totals(repo: FakeRepository, tripId: string): Promise<TripTotals> {
  return getTripTotals(repo, tripId);
}

describe('addCashMovement guards', () => {
  it('records given and returned movements on an active trip', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);

    const given = await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
      note: 'စထွက် ကြိုပေး',
    });
    expect(given.kind).toBe('given');
    expect(given.amount).toBe(3000000);
    expect(given.tripId).toBe(trip.id);
    expect(given.createdAt).toBe(given.updatedAt);

    const movements = await listCashMovements(repo, trip.id);
    expect(movements).toHaveLength(1);
    expect(movements[0].id).toBe(given.id);
  });

  it('rejects movements on a pending trip', async () => {
    const repo = new FakeRepository();
    const trip = await createTrip(repo, {
      name: 'Pending',
      driverName: 'Ko Aung',
      startDate: '2026-12-09',
    });
    await expect(
      addCashMovement(repo, trip.id, {
        date: '2026-12-09',
        time: '06:00',
        kind: 'given',
        amount: 100000,
      }),
    ).rejects.toBeInstanceOf(TripNotActiveError);
  });

  it('rejects movements on a completed trip', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await completeTrip(repo, trip.id);
    await expect(
      addCashMovement(repo, trip.id, {
        date: '2026-12-09',
        time: '18:00',
        kind: 'returned',
        amount: 100000,
      }),
    ).rejects.toBeInstanceOf(TripNotActiveError);
  });

  it('rejects movements for a missing trip', async () => {
    const repo = new FakeRepository();
    await expect(
      addCashMovement(repo, 'no-such-trip', {
        date: '2026-12-09',
        time: '06:00',
        kind: 'given',
        amount: 100000,
      }),
    ).rejects.toBeInstanceOf(TripNotFoundError);
    await expect(listCashMovements(repo, 'no-such-trip')).rejects.toBeInstanceOf(
      TripNotFoundError,
    );
  });

  it.each([0, -50000, 1.5, Number.NaN])(
    'rejects a non-positive-integer amount: %s',
    async (amount) => {
      const repo = new FakeRepository();
      const trip = await activeTrip(repo);
      await expect(
        addCashMovement(repo, trip.id, {
          date: '2026-12-09',
          time: '06:00',
          kind: 'given',
          amount,
        }),
      ).rejects.toThrow(/positive integer/);
    },
  );
});

describe('deleteCashMovement', () => {
  it('deletes a movement and the totals follow', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    const movement = await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 500000,
    });
    expect((await totals(repo, trip.id)).totalGiven).toBe(500000);

    await deleteCashMovement(repo, movement.id);

    expect(await listCashMovements(repo, trip.id)).toEqual([]);
    expect((await totals(repo, trip.id)).totalGiven).toBe(0);
  });

  it('rejects deleting a missing movement', async () => {
    const repo = new FakeRepository();
    await expect(deleteCashMovement(repo, 'nope')).rejects.toBeInstanceOf(
      CashMovementNotFoundError,
    );
  });

  it('deleting a trip removes its movements too', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 500000,
    });
    await deleteTrip(repo, trip.id);
    expect(await repo.listAllCashMovements()).toEqual([]);
  });
});

describe('settlement math (owner example)', () => {
  it('positive: advance 3,000,000 + top-up 500,000 + freight 1,470,000, spent 3,200,000 -> 1,770,000 still with the driver', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
      note: 'ကြိုပေး',
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-12-10',
      time: '09:00',
      kind: 'given',
      amount: 500000,
      note: 'ထပ်လွဲ',
    });
    await spend(repo, trip.id, 3200000);

    const t = await totals(repo, trip.id);
    expect(t.totalGiven).toBe(3500000);
    expect(t.totalExpense).toBe(3200000);
    expect(t.totalReturned).toBe(0);
    // Step 5.1: held = 3,500,000 given + 1,470,000 freight collected
    expect(t.driverHeld).toBe(4970000);
    // settlement = 4,970,000 held - 3,200,000 spent - 0 returned
    expect(t.settlement).toBe(1770000);
  });

  it('zero: returning the leftover settles the account exactly (စာရင်းကိုက်)', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
    });
    await spend(repo, trip.id, 2700000);
    // the driver hands back everything left in his hands:
    // 3,000,000 given + 1,470,000 freight - 2,700,000 spent = 1,770,000
    await addCashMovement(repo, trip.id, {
      date: '2026-12-11',
      time: '17:00',
      kind: 'returned',
      amount: 1770000,
    });

    const t = await totals(repo, trip.id);
    expect(t.totalGiven).toBe(3000000);
    expect(t.driverHeld).toBe(4470000);
    expect(t.totalReturned).toBe(1770000);
    expect(t.settlement).toBe(0);
  });

  it('negative: spent 5,170,000 against 4,970,000 held (3,500,000 given + 1,470,000 freight) -> driver covered 200,000', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-12-10',
      time: '09:00',
      kind: 'given',
      amount: 500000,
    });
    await spend(repo, trip.id, 5170000);

    const t = await totals(repo, trip.id);
    expect(t.driverHeld).toBe(4970000);
    expect(t.settlement).toBe(-200000);
  });

  it('movements never change freight income, expense meaning, or profit', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    await spend(repo, trip.id, 100000);
    const before = await totals(repo, trip.id);

    await addCashMovement(repo, trip.id, {
      date: '2026-12-09',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-12-11',
      time: '17:00',
      kind: 'returned',
      amount: 250000,
    });

    const after = await totals(repo, trip.id);
    expect(after.freightIncome).toBe(before.freightIncome);
    expect(after.totalExpense).toBe(before.totalExpense);
    expect(after.profit).toBe(before.profit);
    // this trip has no home money, so given is the cash movement alone
    expect(after.totalGiven).toBe(3000000);
    // settlement = 3,000,000 given + 1,470,000 freight - 100,000 spent
    // - 250,000 returned
    expect(after.settlement).toBe(3000000 + 1470000 - 100000 - 250000);
  });

  it('a trip with no movements: given/returned are zero, but the driver still holds the freight he collected', async () => {
    const repo = new FakeRepository();
    const trip = await activeTrip(repo);
    const t = await totals(repo, trip.id);
    expect(t.totalGiven).toBe(0);
    expect(t.totalReturned).toBe(0);
    // Step 5.1: the freight (850,000 + 620,000) sits in the driver's hands
    expect(t.driverHeld).toBe(1470000);
    expect(t.settlement).toBe(1470000);
  });
});
