import {
  addExpense,
  createTrip,
  getDataCounts,
  getTrip,
  listExpenses,
  startTrip,
  TripNotFoundError,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

function newRepo() {
  return new FakeRepository();
}

async function makeActiveTrip(repo: FakeRepository) {
  const trip = await createTrip(repo, {
    name: 'ရန်ကုန် – မန္တလေး',
    driverName: 'ကိုအောင်',
    startDate: '2026-04-06',
    incomeUp: 850000,
  });
  await startTrip(repo, trip.id);
  return trip;
}

describe('getTrip', () => {
  it('returns the trip that was created', async () => {
    const repo = newRepo();
    const created = await createTrip(repo, {
      name: 'A – B',
      driverName: 'D',
      startDate: '2026-04-01',
    });
    const fetched = await getTrip(repo, created.id);
    expect(fetched.id).toBe(created.id);
    expect(fetched.name).toBe('A – B');
    expect(fetched.status).toBe('pending');
  });

  it('throws TripNotFoundError for an unknown id', async () => {
    const repo = newRepo();
    await expect(getTrip(repo, 'no-such-id')).rejects.toThrow(
      TripNotFoundError,
    );
  });
});

describe('listExpenses', () => {
  it('returns the trip expenses oldest first and only that trip', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    const other = await makeActiveTrip(repo);

    await addExpense(repo, other.id, {
      date: '2026-04-06',
      time: '08:00',
      type: 'food',
      leg: 'up',
      amount: 5000,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-07',
      time: '09:00',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    await addExpense(repo, trip.id, {
      date: '2026-04-06',
      time: '07:30',
      type: 'road',
      leg: 'up',
      amount: 28000,
    });

    const expenses = await listExpenses(repo, trip.id);
    expect(expenses).toHaveLength(2);
    expect(expenses[0].type).toBe('road');
    expect(expenses[1].type).toBe('fuel');
    expect(expenses.every((e) => e.tripId === trip.id)).toBe(true);
  });

  it('returns an empty list for a trip without expenses', async () => {
    const repo = newRepo();
    const trip = await makeActiveTrip(repo);
    await expect(listExpenses(repo, trip.id)).resolves.toEqual([]);
  });

  it('throws TripNotFoundError for an unknown trip', async () => {
    const repo = newRepo();
    await expect(listExpenses(repo, 'no-such-id')).rejects.toThrow(
      TripNotFoundError,
    );
  });
});

describe('getDataCounts', () => {
  it('counts trips and expenses across the whole store', async () => {
    const repo = newRepo();
    await expect(getDataCounts(repo)).resolves.toEqual({
      tripCount: 0,
      expenseCount: 0,
    });

    const a = await makeActiveTrip(repo);
    const b = await makeActiveTrip(repo);
    await addExpense(repo, a.id, {
      date: '2026-04-06',
      time: '08:00',
      type: 'fuel',
      leg: 'up',
      amount: 10000,
    });
    await addExpense(repo, a.id, {
      date: '2026-04-06',
      time: '09:00',
      type: 'home_extra',
      leg: 'up',
      amount: 20000,
    });
    await addExpense(repo, b.id, {
      date: '2026-04-06',
      time: '10:00',
      type: 'food',
      leg: 'down',
      amount: 3000,
    });

    await expect(getDataCounts(repo)).resolves.toEqual({
      tripCount: 2,
      expenseCount: 3,
    });
  });
});
