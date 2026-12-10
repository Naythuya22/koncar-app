import type { SafetyBackupStore } from '../../data/safetyBackupStore';
import { CURRENT_SCHEMA_VERSION } from '../../data/migrations';
import {
  BackupValidationError,
  exportData,
  importData,
  type KoncarBackup,
} from '../backupService';
import { createNote, listNotes } from '../noteService';
import {
  addCashMovement,
  addExpense,
  createTrip,
  getDataCounts,
  getTrip,
  listCashMovements,
  listTrips,
  startTrip,
  updateTripNote,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

class InMemorySafetyBackupStore implements SafetyBackupStore {
  private json: string | null = null;

  async save(json: string): Promise<void> {
    this.json = json;
  }

  async load(): Promise<string | null> {
    return this.json;
  }
}

function byId<T extends { id: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.id.localeCompare(b.id));
}

/** Two trips with a mix of expense rows (incl. a home_extra income row). */
async function seedRepo(repo: FakeRepository): Promise<void> {
  const tripA = await createTrip(repo, {
    name: 'Yangon – Mandalay',
    driverName: 'Ko Aung',
    startDate: '2026-04-06',
    incomeUp: 850000,
    incomeDown: 620000,
    homeExtra: 100000,
    homeExtraNote: 'cash',
  });
  await startTrip(repo, tripA.id);
  await addExpense(repo, tripA.id, {
    date: '2026-04-06',
    time: '08:30',
    type: 'fuel',
    leg: 'up',
    amount: 85000,
    note: 'diesel',
  });
  await addExpense(repo, tripA.id, {
    date: '2026-04-06',
    time: '12:15',
    type: 'home_extra',
    leg: 'up',
    amount: 50000,
  });
  await addExpense(repo, tripA.id, {
    date: '2026-04-07',
    time: '09:00',
    type: 'food',
    leg: 'down',
    amount: 15000,
  });

  const tripB = await createTrip(repo, {
    name: 'Mandalay – Myitkyina',
    driverName: 'Ko Aung',
    startDate: '2026-04-10',
    incomeUp: 400000,
  });
  await startTrip(repo, tripB.id);
  await addExpense(repo, tripB.id, {
    date: '2026-04-10',
    time: '07:45',
    type: 'gate',
    leg: 'up',
    amount: 30500,
  });
}

async function totalsByTripId(repo: FakeRepository) {
  const summaries = await listTrips(repo);
  return Object.fromEntries(summaries.map((s) => [s.trip.id, s.totals]));
}

describe('exportData', () => {
  it('produces the versioned backup shape with all rows', async () => {
    const repo = new FakeRepository();
    await seedRepo(repo);

    const backup = await exportData(repo);

    expect(backup.app).toBe('koncar');
    expect(backup.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(backup.schemaVersion).toBe(3);
    expect(Number.isNaN(Date.parse(backup.exportedAt))).toBe(false);
    expect(backup.trips).toHaveLength(2);
    expect(backup.expenses).toHaveLength(4);
    expect(backup.cashMovements).toEqual([]);
  });

  it('exports an empty store as empty arrays', async () => {
    const backup = await exportData(new FakeRepository());
    expect(backup.trips).toEqual([]);
    expect(backup.expenses).toEqual([]);
    expect(backup.cashMovements).toEqual([]);
  });
});

describe('importData round-trip', () => {
  it('export -> JSON -> import into a fresh repo reproduces the data exactly', async () => {
    const source = new FakeRepository();
    await seedRepo(source);
    const exported = await exportData(source);
    // Simulate the file: only JSON survives the trip to disk and back.
    const parsed = JSON.parse(JSON.stringify(exported)) as unknown;

    const target = new FakeRepository();
    const store = new InMemorySafetyBackupStore();
    const result = await importData(target, parsed, store);

    expect(result).toEqual({ tripCount: 2, expenseCount: 4 });
    const reExported = await exportData(target);
    expect(byId(reExported.trips)).toEqual(byId(exported.trips));
    expect(byId(reExported.expenses)).toEqual(byId(exported.expenses));
    expect(await totalsByTripId(target)).toEqual(await totalsByTripId(source));
  });

  it('replacing a repo with its own export leaves totals unchanged', async () => {
    const repo = new FakeRepository();
    await seedRepo(repo);
    const totalsBefore = await totalsByTripId(repo);
    const countsBefore = await getDataCounts(repo);

    const exported = await exportData(repo);
    const parsed = JSON.parse(JSON.stringify(exported)) as unknown;
    await importData(repo, parsed, new InMemorySafetyBackupStore());

    expect(await totalsByTripId(repo)).toEqual(totalsBefore);
    expect(await getDataCounts(repo)).toEqual(countsBefore);
  });

  it('importing a different backup fully replaces the old data', async () => {
    const source = new FakeRepository();
    await seedRepo(source);
    const parsed = JSON.parse(
      JSON.stringify(await exportData(source)),
    ) as unknown;

    const target = new FakeRepository();
    const stale = await createTrip(target, {
      name: 'Stale trip',
      driverName: 'Nobody',
      startDate: '2025-01-01',
    });
    await importData(target, parsed, new InMemorySafetyBackupStore());

    expect(await target.getTripById(stale.id)).toBeNull();
    expect(await getDataCounts(target)).toEqual({
      tripCount: 2,
      expenseCount: 4,
    });
  });
});

describe('importData safety snapshot', () => {
  it('snapshots the pre-import data through exportData before replacing', async () => {
    const target = new FakeRepository();
    const own = await createTrip(target, {
      name: 'Before import',
      driverName: 'Ko Aung',
      startDate: '2026-05-01',
      incomeUp: 123000,
    });
    const preImportExport = await exportData(target);

    const source = new FakeRepository();
    await seedRepo(source);
    const parsed = JSON.parse(
      JSON.stringify(await exportData(source)),
    ) as unknown;

    const store = new InMemorySafetyBackupStore();
    await importData(target, parsed, store);

    const snapshotJson = await store.load();
    expect(snapshotJson).not.toBeNull();
    const snapshot = JSON.parse(snapshotJson as string) as KoncarBackup;
    expect(snapshot.app).toBe('koncar');
    expect(snapshot.schemaVersion).toBe(preImportExport.schemaVersion);
    expect(byId(snapshot.trips)).toEqual(byId(preImportExport.trips));
    expect(byId(snapshot.expenses)).toEqual(byId(preImportExport.expenses));
    expect(snapshot.trips.map((t) => t.id)).toEqual([own.id]);
  });

  it('takes no snapshot and changes nothing when validation fails', async () => {
    const repo = new FakeRepository();
    await seedRepo(repo);
    const countsBefore = await getDataCounts(repo);
    const store = new InMemorySafetyBackupStore();

    await expect(
      importData(repo, { app: 'other-app' }, store),
    ).rejects.toBeInstanceOf(BackupValidationError);

    expect(await store.load()).toBeNull();
    expect(await getDataCounts(repo)).toEqual(countsBefore);
  });
});

describe('importData validation', () => {
  async function validBackup(): Promise<KoncarBackup> {
    const repo = new FakeRepository();
    await seedRepo(repo);
    return exportData(repo);
  }

  function mutated(
    backup: KoncarBackup,
    mutate: (draft: Record<string, unknown>) => void,
  ): unknown {
    const draft = JSON.parse(JSON.stringify(backup)) as Record<
      string,
      unknown
    >;
    mutate(draft);
    return draft;
  }

  it('rejects a backup from a newer schemaVersion and imports nothing', async () => {
    const backup = await validBackup();
    const parsed = mutated(backup, (draft) => {
      draft.schemaVersion = CURRENT_SCHEMA_VERSION + 1;
    });

    const target = new FakeRepository();
    await expect(
      importData(target, parsed, new InMemorySafetyBackupStore()),
    ).rejects.toBeInstanceOf(BackupValidationError);
    expect(await getDataCounts(target)).toEqual({
      tripCount: 0,
      expenseCount: 0,
    });
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'koncar'],
    ['wrong app name', { app: 'other', schemaVersion: 1, exportedAt: 'x', trips: [], expenses: [] }],
  ])('rejects a malformed top level: %s', async (_label, parsed) => {
    const target = new FakeRepository();
    await expect(
      importData(target, parsed, new InMemorySafetyBackupStore()),
    ).rejects.toBeInstanceOf(BackupValidationError);
    expect(await getDataCounts(target)).toEqual({
      tripCount: 0,
      expenseCount: 0,
    });
  });

  it.each([
    [
      'schemaVersion missing',
      (d: Record<string, unknown>) => {
        delete d.schemaVersion;
      },
    ],
    [
      'schemaVersion not an integer',
      (d: Record<string, unknown>) => {
        d.schemaVersion = '1';
      },
    ],
    [
      'trips not an array',
      (d: Record<string, unknown>) => {
        d.trips = {};
      },
    ],
    [
      'expenses not an array',
      (d: Record<string, unknown>) => {
        d.expenses = null;
      },
    ],
    [
      'trip income as a string',
      (d: Record<string, unknown>) => {
        (d.trips as Record<string, unknown>[])[0].incomeUp = '850000';
      },
    ],
    [
      'trip income as a float',
      (d: Record<string, unknown>) => {
        (d.trips as Record<string, unknown>[])[0].incomeDown = 1.5;
      },
    ],
    [
      'trip with an unknown status',
      (d: Record<string, unknown>) => {
        (d.trips as Record<string, unknown>[])[0].status = 'flying';
      },
    ],
    [
      'trip with a bad startDate',
      (d: Record<string, unknown>) => {
        (d.trips as Record<string, unknown>[])[0].startDate = '06/04/2026';
      },
    ],
    [
      'expense with an unknown type',
      (d: Record<string, unknown>) => {
        (d.expenses as Record<string, unknown>[])[0].type = 'rocket_fuel';
      },
    ],
    [
      'expense with a zero amount',
      (d: Record<string, unknown>) => {
        (d.expenses as Record<string, unknown>[])[0].amount = 0;
      },
    ],
    [
      'expense with a negative amount',
      (d: Record<string, unknown>) => {
        (d.expenses as Record<string, unknown>[])[0].amount = -5000;
      },
    ],
    [
      'expense pointing at a missing trip',
      (d: Record<string, unknown>) => {
        (d.expenses as Record<string, unknown>[])[0].tripId = 'no-such-trip';
      },
    ],
    [
      'duplicate trip ids',
      (d: Record<string, unknown>) => {
        const trips = d.trips as Record<string, unknown>[];
        trips[1].id = trips[0].id;
      },
    ],
  ])('rejects a malformed backup: %s', async (_label, mutate) => {
    const backup = await validBackup();
    const parsed = mutated(backup, mutate);

    const target = new FakeRepository();
    await seedRepo(target);
    const countsBefore = await getDataCounts(target);
    const ownBefore = await exportData(target);

    await expect(
      importData(target, parsed, new InMemorySafetyBackupStore()),
    ).rejects.toBeInstanceOf(BackupValidationError);
    // Nothing imported: the target's own data is fully intact.
    expect(await getDataCounts(target)).toEqual(countsBefore);
    const after = await exportData(target);
    expect(byId(after.trips)).toEqual(byId(ownBefore.trips));
    expect(byId(after.expenses)).toEqual(byId(ownBefore.expenses));
  });
});

describe('cash movements in backups (Step 4)', () => {
  /** One active trip with an expense and given/returned movements. */
  async function seedRepoWithMovements(
    repo: FakeRepository,
  ): Promise<string> {
    const trip = await createTrip(repo, {
      name: 'Yangon – Mandalay',
      driverName: 'Ko Aung',
      startDate: '2026-04-06',
      incomeUp: 850000,
    });
    await startTrip(repo, trip.id);
    await addExpense(repo, trip.id, {
      date: '2026-04-06',
      time: '08:30',
      type: 'fuel',
      leg: 'up',
      amount: 85000,
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-04-06',
      time: '06:00',
      kind: 'given',
      amount: 3000000,
      note: 'ကြိုပေး',
    });
    await addCashMovement(repo, trip.id, {
      date: '2026-04-08',
      time: '17:00',
      kind: 'returned',
      amount: 250000,
    });
    return trip.id;
  }

  it('round-trip reproduces movements exactly and keeps settlement', async () => {
    const source = new FakeRepository();
    const tripId = await seedRepoWithMovements(source);
    const exported = await exportData(source);
    expect(exported.schemaVersion).toBe(3);
    expect(exported.cashMovements).toHaveLength(2);
    const parsed = JSON.parse(JSON.stringify(exported)) as unknown;

    const target = new FakeRepository();
    await importData(target, parsed, new InMemorySafetyBackupStore());

    const reExported = await exportData(target);
    expect(byId(reExported.cashMovements)).toEqual(
      byId(exported.cashMovements),
    );
    expect(await totalsByTripId(target)).toEqual(await totalsByTripId(source));
    const movements = await listCashMovements(target, tripId);
    expect(movements.map((m) => m.kind)).toEqual(['given', 'returned']);
  });

  it('accepts a v1 backup (schemaVersion 1, no cashMovements field) as empty movements', async () => {
    const source = new FakeRepository();
    await seedRepo(source);
    const exported = await exportData(source);
    // Rebuild the file exactly as the 0.1.0 app wrote it: v1, no movements.
    const v1Draft = JSON.parse(JSON.stringify(exported)) as Record<
      string,
      unknown
    >;
    v1Draft.schemaVersion = 1;
    delete v1Draft.cashMovements;

    const target = new FakeRepository();
    const result = await importData(
      target,
      v1Draft,
      new InMemorySafetyBackupStore(),
    );

    expect(result).toEqual({ tripCount: 2, expenseCount: 4 });
    const reExported = await exportData(target);
    expect(reExported.cashMovements).toEqual([]);
    expect(byId(reExported.trips)).toEqual(byId(exported.trips));
    expect(byId(reExported.expenses)).toEqual(byId(exported.expenses));
    expect(await totalsByTripId(target)).toEqual(await totalsByTripId(source));
  });

  it.each([
    [
      'cashMovements not an array',
      (d: Record<string, unknown>) => {
        d.cashMovements = 'many';
      },
    ],
    [
      'movement with an unknown kind',
      (d: Record<string, unknown>) => {
        (d.cashMovements as Record<string, unknown>[])[0].kind = 'lent';
      },
    ],
    [
      'movement with a float amount',
      (d: Record<string, unknown>) => {
        (d.cashMovements as Record<string, unknown>[])[0].amount = 1.5;
      },
    ],
    [
      'movement with a zero amount',
      (d: Record<string, unknown>) => {
        (d.cashMovements as Record<string, unknown>[])[0].amount = 0;
      },
    ],
    [
      'movement with a string amount',
      (d: Record<string, unknown>) => {
        (d.cashMovements as Record<string, unknown>[])[0].amount = '3000000';
      },
    ],
    [
      'movement pointing at a missing trip',
      (d: Record<string, unknown>) => {
        (d.cashMovements as Record<string, unknown>[])[0].tripId =
          'no-such-trip';
      },
    ],
    [
      'duplicate movement ids',
      (d: Record<string, unknown>) => {
        const movements = d.cashMovements as Record<string, unknown>[];
        movements.push({ ...movements[0] });
      },
    ],
  ])('rejects a malformed v2 backup: %s', async (_label, mutate) => {
    const source = new FakeRepository();
    await seedRepoWithMovements(source);
    const backup = await exportData(source);
    const draft = JSON.parse(JSON.stringify(backup)) as Record<
      string,
      unknown
    >;
    mutate(draft);

    const target = new FakeRepository();
    await seedRepoWithMovements(target);
    const ownBefore = await exportData(target);

    await expect(
      importData(target, draft, new InMemorySafetyBackupStore()),
    ).rejects.toBeInstanceOf(BackupValidationError);
    // Nothing imported: the target's own data (incl. movements) is intact.
    const after = await exportData(target);
    expect(byId(after.trips)).toEqual(byId(ownBefore.trips));
    expect(byId(after.expenses)).toEqual(byId(ownBefore.expenses));
    expect(byId(after.cashMovements)).toEqual(byId(ownBefore.cashMovements));
  });
});

describe('notes in backups (Step 6)', () => {
  it('round-trips trip notes and standalone notes exactly', async () => {
    const source = new FakeRepository();
    await seedRepo(source);
    const [first] = await listTrips(source);
    await updateTripNote(source, first.trip.id, 'လမ်းမှာ တာယာ လဲခဲ့တယ်');
    await createNote(source, { title: 'ဆီဆိုင်', body: 'မိုးညှင်း ဆီဆိုင် ဖုန်း 09…' });
    await createNote(source, { title: '', body: 'ခေါင်းစဉ် မဲ့ မှတ်စု' });

    const exported = await exportData(source);
    expect(exported.notes).toHaveLength(2);
    const parsed = JSON.parse(JSON.stringify(exported)) as unknown;

    const target = new FakeRepository();
    await importData(target, parsed, new InMemorySafetyBackupStore());

    const reExported = await exportData(target);
    expect(byId(reExported.notes)).toEqual(byId(exported.notes));
    expect(byId(reExported.trips)).toEqual(byId(exported.trips));
    const trip = await getTrip(target, first.trip.id);
    expect(trip.note).toBe('လမ်းမှာ တာယာ လဲခဲ့တယ်');
    expect(await listNotes(target)).toHaveLength(2);
  });

  it('accepts a pre-Step-6 backup (schemaVersion 2, no notes field, trips without note)', async () => {
    const source = new FakeRepository();
    await seedRepo(source);
    const exported = await exportData(source);
    // Rebuild the file exactly as the 0.3.x app wrote it.
    const oldDraft = JSON.parse(JSON.stringify(exported)) as Record<
      string,
      unknown
    >;
    oldDraft.schemaVersion = 2;
    delete oldDraft.notes;
    for (const trip of oldDraft.trips as Record<string, unknown>[]) {
      delete trip.note;
    }

    const target = new FakeRepository();
    // The target has its own note, which the replace-all import must clear.
    await createNote(target, { title: 'အဟောင်း', body: 'ပျက်သွားမယ့် မှတ်စု' });

    const result = await importData(
      target,
      oldDraft,
      new InMemorySafetyBackupStore(),
    );

    expect(result).toEqual({ tripCount: 2, expenseCount: 4 });
    expect(await listNotes(target)).toEqual([]);
    const trips = await listTrips(target);
    for (const { trip } of trips) {
      expect(trip.note).toBe('');
    }
  });

  it('rejects a malformed notes entry and imports nothing', async () => {
    const source = new FakeRepository();
    await createNote(source, { title: 'မှတ်စု', body: 'စာသား' });
    const exported = await exportData(source);
    const draft = JSON.parse(JSON.stringify(exported)) as Record<
      string,
      unknown
    >;
    (draft.notes as Record<string, unknown>[])[0].body = 42;

    const target = new FakeRepository();
    await expect(
      importData(target, draft, new InMemorySafetyBackupStore()),
    ).rejects.toBeInstanceOf(BackupValidationError);
    expect(await listNotes(target)).toEqual([]);
  });

  it('never includes anything resembling an API key in an export', async () => {
    const repo = new FakeRepository();
    await seedRepo(repo);
    await createNote(repo, { title: 'မှတ်စု', body: 'စာသား' });
    const exported = await exportData(repo);
    const json = JSON.stringify(exported);
    expect(json).not.toContain('apiKey');
    expect(json).not.toContain('api_key');
    expect(Object.keys(exported).sort()).toEqual(
      [
        'app',
        'cashMovements',
        'expenses',
        'exportedAt',
        'notes',
        'schemaVersion',
        'trips',
      ].sort(),
    );
  });
});
