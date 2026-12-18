import type { ExpenseType } from '../../constants';
import {
  addCashMovement,
  addExpense,
  createTrip,
  monthlySummary,
  startTrip,
  tripReport,
  TripNotFoundError,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

/**
 * Owner fixture (2026-12-18 screenshots): Dec 2026, 2 trips.
 * Combined: freight 16,003,000; expenses 21,069,700; given 14,293,000;
 * profit -5,066,700. Trip profits: 12-10 +664,000, 12-02 -5,730,700.
 * Per-trip freight/expense/category splits below are constructed so every
 * combined figure and both trip profits match the screenshots exactly.
 */
async function ownerFixture() {
  const repo = new FakeRepository();

  const a = await createTrip(repo, {
    name: 'ခရီးစဉ် A',
    driverName: 'ကားဆရာ',
    startDate: '2026-12-10',
    incomeUp: 8000000,
  });
  await startTrip(repo, a.id);
  const aCats: [ExpenseType, number][] = [
    ['road', 2000000],
    ['repair', 1500000],
    ['food', 1200000],
    ['fuel', 1300000],
    ['truck_rent', 700000],
    ['driver_salary', 600000],
    ['misc', 36000],
  ];
  for (const [type, amount] of aCats) {
    await addExpense(repo, a.id, {
      date: '2026-12-10',
      time: '08:00',
      type,
      leg: 'up',
      amount,
    });
  }
  await addCashMovement(repo, a.id, {
    date: '2026-12-10',
    time: '07:00',
    kind: 'given',
    amount: 7000000,
  });

  const b = await createTrip(repo, {
    name: 'ခရီးစဉ် B',
    driverName: 'ကားဆရာ',
    startDate: '2026-12-02',
    incomeUp: 8003000,
  });
  await startTrip(repo, b.id);
  const bCats: [ExpenseType, number][] = [
    ['road', 4150000],
    ['repair', 3692200],
    ['food', 2150000],
    ['fuel', 1980000],
    ['truck_rent', 1000000],
    ['driver_salary', 700000],
    ['misc', 61500],
  ];
  for (const [type, amount] of bCats) {
    await addExpense(repo, b.id, {
      date: '2026-12-02',
      time: '08:00',
      type,
      leg: 'up',
      amount,
    });
  }
  await addCashMovement(repo, b.id, {
    date: '2026-12-02',
    time: '07:00',
    kind: 'given',
    amount: 7293000,
  });

  return { repo, a, b };
}

describe('tripReport (per-trip report, v0.5.5)', () => {
  it('combined monthly summary matches owner screenshots', async () => {
    const { repo } = await ownerFixture();
    const ms = await monthlySummary(repo, '2026-12');
    expect(ms.tripCount).toBe(2);
    expect(ms.freightIncome).toBe(16003000);
    expect(ms.totalExpense).toBe(21069700);
    expect(ms.totalGiven).toBe(14293000);
    expect(ms.profit).toBe(-5066700);
  });

  it('each trip profit matches and sums to combined profit', async () => {
    const { repo, a, b } = await ownerFixture();
    const ra = await tripReport(repo, a.id);
    const rb = await tripReport(repo, b.id);
    expect(ra.totals.profit).toBe(664000);
    expect(rb.totals.profit).toBe(-5730700);
    expect(ra.totals.profit + rb.totals.profit).toBe(-5066700);
  });

  it('per-trip categories only include that trip and sum to its expense', async () => {
    const { repo, a, b } = await ownerFixture();
    const ra = await tripReport(repo, a.id);
    const rb = await tripReport(repo, b.id);
    expect(ra.categories.road).toBe(2000000);
    expect(rb.categories.road).toBe(4150000);
    const sum = (r: typeof ra) =>
      Object.values(r.categories).reduce((x, y) => x + (y ?? 0), 0);
    expect(sum(ra)).toBe(ra.totals.totalExpense);
    expect(sum(rb)).toBe(rb.totals.totalExpense);
    // Combined category totals from the screenshot.
    expect((ra.categories.road ?? 0) + (rb.categories.road ?? 0)).toBe(6150000);
    expect((ra.categories.repair ?? 0) + (rb.categories.repair ?? 0)).toBe(5192200);
    expect((ra.categories.misc ?? 0) + (rb.categories.misc ?? 0)).toBe(97500);
  });

  it('settlement = given + freight - expenses - returned per trip', async () => {
    const { repo, a, b } = await ownerFixture();
    const ra = await tripReport(repo, a.id);
    const rb = await tripReport(repo, b.id);
    expect(ra.totals.settlement).toBe(7000000 + 8000000 - 7336000);
    expect(rb.totals.settlement).toBe(7293000 + 8003000 - 13733700);
  });

  it('throws TripNotFoundError for an unknown trip', async () => {
    const { repo } = await ownerFixture();
    await expect(tripReport(repo, 'no-such-id')).rejects.toThrow(
      TripNotFoundError,
    );
  });
});
