/**
 * In-app APK download + install hand-off (v0.5.3).
 *
 * Before v0.5.3 the update flow handed the APK URL to the browser
 * (`Linking.openURL`) and the owner had to download and install from
 * Chrome. This module keeps the whole flow inside the app, POS-style:
 * the APK is downloaded with `expo-file-system`'s DownloadTask (with
 * progress callbacks) into the cache directory, then opened with the
 * platform file preview — on Android that is an ACTION_VIEW intent,
 * which the system package installer handles for an .apk file.
 *
 * Kept separate from `updateService.ts` so that module stays pure and
 * unit-testable in a plain node environment (no native imports).
 */
import { File, Paths } from 'expo-file-system';

import { downloadProgressPercent } from './updateService';

/**
 * Downloads the APK at `apkUrl` into the cache dir, reporting whole
 * percent progress (null while the total size is unknown). Resolves
 * with the downloaded file; rejects on any network/native failure.
 */
export async function downloadUpdateApk(
  apkUrl: string,
  onProgress?: (percent: number | null) => void,
): Promise<File> {
  const destination = new File(Paths.cache, 'koncar-update.apk');
  if (destination.exists) {
    destination.delete();
  }
  const task = File.createDownloadTask(apkUrl, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      onProgress?.(downloadProgressPercent(bytesWritten, totalBytes));
    },
  });
  const file = await task.downloadAsync();
  if (!file) {
    throw new Error('update-download-failed');
  }
  return file;
}

/**
 * Opens the downloaded APK with the platform preview flow (Android:
 * ACTION_VIEW → system package installer). Rejects when no activity
 * can handle the file, so the caller can offer the browser fallback.
 */
export async function openDownloadedApk(file: File): Promise<void> {
  await file.preview();
}
