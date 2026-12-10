import {
  countNotes,
  createNote,
  deleteNote,
  getNote,
  listNotes,
  NoteNotFoundError,
  updateNote,
} from '../noteService';
import {
  createTrip,
  getTrip,
  updateTripNote,
} from '../tripService';
import { FakeRepository } from './fakeRepository';

describe('noteService — standalone notes CRUD', () => {
  it('creates, reads, lists (newest first), updates and deletes notes', async () => {
    const repo = new FakeRepository();
    const first = await createNote(repo, {
      title: 'ပထမ',
      body: 'ပထမ မှတ်စု စာသား',
    });
    const second = await createNote(repo, {
      title: 'ဒုတိယ',
      body: 'ဒုတိယ မှတ်စု',
    });

    expect(first.id).toBeTruthy();
    expect(first.title).toBe('ပထမ');
    expect(await getNote(repo, first.id)).toEqual(first);
    expect(await countNotes(repo)).toBe(2);

    const listed = await listNotes(repo);
    expect(listed.map((n) => n.id)).toEqual([second.id, first.id]);

    const updated = await updateNote(repo, first.id, {
      title: 'ပထမ (ပြင်)',
      body: 'ပြင်ထားတဲ့ စာသား',
    });
    expect(updated.title).toBe('ပထမ (ပြင်)');
    expect(updated.body).toBe('ပြင်ထားတဲ့ စာသား');
    expect(updated.createdAt).toBe(first.createdAt);
    expect((await getNote(repo, first.id)).body).toBe('ပြင်ထားတဲ့ စာသား');

    await deleteNote(repo, first.id);
    expect(await countNotes(repo)).toBe(1);
    await expect(getNote(repo, first.id)).rejects.toBeInstanceOf(
      NoteNotFoundError,
    );
  });

  it('trims title and body, and allows a note with only a body', async () => {
    const repo = new FakeRepository();
    const note = await createNote(repo, { body: '  စာသား သီးသန့်  ' });
    expect(note.title).toBe('');
    expect(note.body).toBe('စာသား သီးသန့်');
  });

  it('rejects a note with neither title nor body', async () => {
    const repo = new FakeRepository();
    await expect(createNote(repo, { title: ' ', body: '' })).rejects.toThrow(
      'title or a body',
    );
    await expect(createNote(repo, {})).rejects.toThrow('title or a body');
    expect(await countNotes(repo)).toBe(0);
  });

  it('rejects updating or deleting a missing note', async () => {
    const repo = new FakeRepository();
    await expect(
      updateNote(repo, 'no-such-id', { title: 'x', body: 'y' }),
    ).rejects.toBeInstanceOf(NoteNotFoundError);
    await expect(deleteNote(repo, 'no-such-id')).rejects.toBeInstanceOf(
      NoteNotFoundError,
    );
  });
});

describe('trip note (Step 6)', () => {
  it('round-trips through createTrip and updateTripNote', async () => {
    const repo = new FakeRepository();
    const withNote = await createTrip(repo, {
      name: 'MDY',
      driverName: 'KMN',
      startDate: '2026-12-10',
      note: 'ကုန် နောက်ကျနိုင်တယ်',
    });
    expect(withNote.note).toBe('ကုန် နောက်ကျနိုင်တယ်');
    expect((await getTrip(repo, withNote.id)).note).toBe(
      'ကုန် နောက်ကျနိုင်တယ်',
    );

    const updated = await updateTripNote(repo, withNote.id, 'အခြေအနေ ပြောင်းပြီ');
    expect(updated.note).toBe('အခြေအနေ ပြောင်းပြီ');
    expect((await getTrip(repo, withNote.id)).note).toBe(
      'အခြေအနေ ပြောင်းပြီ',
    );

    // Clearing works too.
    await updateTripNote(repo, withNote.id, '');
    expect((await getTrip(repo, withNote.id)).note).toBe('');
  });

  it('defaults to an empty note when none is given (pre-v3 data shape)', async () => {
    const repo = new FakeRepository();
    const trip = await createTrip(repo, {
      name: 'MDY',
      driverName: 'KMN',
      startDate: '2026-12-10',
    });
    expect(trip.note).toBe('');
  });
});
