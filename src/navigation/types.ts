/**
 * Navigation param lists — shared by App.tsx (tabs) and the Trips stack so
 * cross-navigation (e.g. TripDetail → Records tab) stays type-safe.
 */

export type RootTabParamList = {
  Trips: undefined;
  Records: { tripId?: string } | undefined;
  Notes: undefined;
  Reports: undefined;
  Agent: undefined;
  Settings: undefined;
};

export type TripsStackParamList = {
  TripsList: undefined;
  TripCreate: undefined;
  TripDetail: { tripId: string };
  EditIncome: { tripId: string };
};

export type NotesStackParamList = {
  NotesList: undefined;
  /** No noteId → create a new note; with noteId → edit that note. */
  NoteEdit: { noteId?: string } | undefined;
};
