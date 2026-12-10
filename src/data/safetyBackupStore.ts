import { File, Paths } from 'expo-file-system';

/**
 * Safety-backup store — the file layer that keeps ONE rolling safety copy of
 * the app's data inside app-private storage (Paths.document, safe from
 * system cleanup). importData (services/backupService.ts) writes the
 * pre-import snapshot here before it replaces all data, so a bad import can
 * be undone by re-importing this copy.
 *
 * The service layer depends only on the SafetyBackupStore interface, never on
 * expo-file-system directly, so tests substitute an in-memory store and run
 * in plain node.
 */
export interface SafetyBackupStore {
  /** Persist the given backup JSON, replacing any previous safety copy. */
  save(json: string): Promise<void>;
  /** The stored safety-copy JSON, or null when none exists yet. */
  load(): Promise<string | null>;
}

export const SAFETY_BACKUP_FILENAME = 'koncar-safety-backup.json';

/** Production store backed by a single file in the document directory. */
export class FileSafetyBackupStore implements SafetyBackupStore {
  private file(): File {
    return new File(Paths.document, SAFETY_BACKUP_FILENAME);
  }

  async save(json: string): Promise<void> {
    const file = this.file();
    if (!file.exists) {
      file.create();
    }
    file.write(json);
  }

  async load(): Promise<string | null> {
    const file = this.file();
    if (!file.exists) {
      return null;
    }
    return file.text();
  }
}

let sharedStore: FileSafetyBackupStore | null = null;

/** App-wide safety-backup store instance. */
export function getAppSafetyBackupStore(): SafetyBackupStore {
  if (!sharedStore) {
    sharedStore = new FileSafetyBackupStore();
  }
  return sharedStore;
}
