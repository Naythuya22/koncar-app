import type { KoncarRepository } from '../data/repository';
import type { Note } from '../data/types';
import { newId } from './tripService';

/**
 * Standalone notes service (Step 6) — the မှတ်စု tab. Free memos, unrelated
 * to trips and money. Same layering as tripService: UI calls these
 * functions; only the repository touches storage.
 */

export class NoteNotFoundError extends Error {
  constructor(noteId: string) {
    super(`Note not found: ${noteId}`);
    this.name = 'NoteNotFoundError';
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

async function requireNote(
  repo: KoncarRepository,
  noteId: string,
): Promise<Note> {
  const note = await repo.getNoteById(noteId);
  if (!note) {
    throw new NoteNotFoundError(noteId);
  }
  return note;
}

function assertHasContent(title: string, body: string): void {
  if (!title.trim() && !body.trim()) {
    throw new Error('Note must have a title or a body');
  }
}

export interface CreateNoteInput {
  title?: string;
  body?: string;
}

export async function createNote(
  repo: KoncarRepository,
  input: CreateNoteInput,
): Promise<Note> {
  const title = input.title ?? '';
  const body = input.body ?? '';
  assertHasContent(title, body);
  const ts = nowIso();
  const note: Note = {
    id: newId(),
    title: title.trim(),
    body: body.trim(),
    createdAt: ts,
    updatedAt: ts,
  };
  await repo.insertNote(note);
  return note;
}

export interface UpdateNoteInput {
  title: string;
  body: string;
}

export async function updateNote(
  repo: KoncarRepository,
  noteId: string,
  input: UpdateNoteInput,
): Promise<Note> {
  assertHasContent(input.title, input.body);
  const note = await requireNote(repo, noteId);
  const updated: Note = {
    ...note,
    title: input.title.trim(),
    body: input.body.trim(),
    updatedAt: nowIso(),
  };
  await repo.updateNote(updated);
  return updated;
}

export async function deleteNote(
  repo: KoncarRepository,
  noteId: string,
): Promise<void> {
  await requireNote(repo, noteId);
  await repo.deleteNote(noteId);
}

/** Read a single note (throws NoteNotFoundError when absent). */
export async function getNote(
  repo: KoncarRepository,
  noteId: string,
): Promise<Note> {
  return requireNote(repo, noteId);
}

/** All notes, newest first. */
export async function listNotes(repo: KoncarRepository): Promise<Note[]> {
  return repo.listNotes();
}

/** Number of stored notes, for the Settings data summary. */
export async function countNotes(repo: KoncarRepository): Promise<number> {
  const notes = await repo.listNotes();
  return notes.length;
}
