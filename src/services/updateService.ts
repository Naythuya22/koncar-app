/**
 * In-app update check (Step 7 — cloud build & release).
 *
 * The app's releases are published to the public GitHub repo
 * `Naythuya22/koncar-app` by `.github/workflows/build-release.yml`. Every
 * release carries two assets with fixed "latest" download URLs:
 *   - `version.json`  { "version": "x.y.z", "apkUrl": "..." }
 *   - `koncar.apk`    the installable preview APK
 *
 * Checking is MANUAL only (the owner taps "Update စစ်ရန်" in Settings) —
 * nothing in this module runs in the background. The parse/compare logic is
 * pure and unit-tested; only `checkForUpdate` touches the network, and it
 * never throws: every failure becomes an `error` result with a plain
 * Burmese message for the screen.
 */

export const LATEST_VERSION_JSON_URL =
  'https://github.com/Naythuya22/koncar-app/releases/latest/download/version.json';

/** Fixed "latest release" APK URL — stable across versions by design. */
export const LATEST_APK_URL =
  'https://github.com/Naythuya22/koncar-app/releases/latest/download/koncar.apk';

export interface LatestReleaseInfo {
  version: string;
  apkUrl: string;
}

export type UpdateCheckResult =
  | {
      status: 'update-available';
      currentVersion: string;
      latestVersion: string;
      apkUrl: string;
    }
  | {
      status: 'up-to-date';
      currentVersion: string;
      latestVersion: string;
    }
  | { status: 'error'; message: string };

export const UPDATE_INFO_UNREADABLE_MESSAGE =
  'Version အချက်အလက် ဖတ်လို့ မရပါ။ ခဏနေ ထပ်စစ်ပါ။';
export const UPDATE_NETWORK_ERROR_MESSAGE =
  'အင်တာနက် ဆက်သွယ်၍ မရပါ။ လိုင်း စစ်ပြီး ထပ်စစ်ပါ။';
export const UPDATE_DOWNLOAD_ERROR_MESSAGE =
  'Download မအောင်မြင်ပါ။ အင်တာနက် စစ်ပြီး ထပ်ကြိုးစားပါ။';

/**
 * Whole-percent progress for a download, or null when the total size is
 * unknown (server sent no length). Clamped to 0–100.
 */
export function downloadProgressPercent(
  bytesWritten: number,
  totalBytes: number,
): number | null {
  if (!totalBytes || totalBytes <= 0) {
    return null;
  }
  const pct = Math.floor((bytesWritten / totalBytes) * 100);
  return Math.min(100, Math.max(0, pct));
}

/**
 * Parses a strict `x.y.z` version (an optional leading `v` is tolerated).
 * Returns the numeric parts, or null for anything else ("1.0", "1.0.0.1",
 * "abc", "", non-strings, negative numbers...).
 */
export function parseVersionParts(input: unknown): [number, number, number] | null {
  if (typeof input !== 'string') {
    return null;
  }
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(input.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** -1 / 0 / 1 as a < = > b, or null when either side is not a valid version. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  if (!pa || !pb) {
    return null;
  }
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) {
      return -1;
    }
    if (pa[i] > pb[i]) {
      return 1;
    }
  }
  return 0;
}

/**
 * Validates the decoded `version.json` payload. Tolerates a missing or
 * unusable `apkUrl` by falling back to the fixed latest-APK URL; a missing
 * or invalid `version` makes the whole payload unusable (null).
 */
export function parseLatestReleaseInfo(raw: unknown): LatestReleaseInfo | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (!parseVersionParts(record.version)) {
    return null;
  }
  const version = (record.version as string).trim().replace(/^v/, '');
  const apkUrl =
    typeof record.apkUrl === 'string' && record.apkUrl.startsWith('https://')
      ? record.apkUrl
      : LATEST_APK_URL;
  return { version, apkUrl };
}

/**
 * Pure decision: given this app's version and the decoded version.json
 * payload, is an update available? Malformed payloads (or an unparsable
 * current version) yield the Burmese "unreadable" error result.
 */
export function evaluateUpdate(
  currentVersion: string,
  raw: unknown,
): UpdateCheckResult {
  const info = parseLatestReleaseInfo(raw);
  const cmp = info ? compareVersions(info.version, currentVersion) : null;
  if (!info || cmp === null) {
    return { status: 'error', message: UPDATE_INFO_UNREADABLE_MESSAGE };
  }
  if (cmp > 0) {
    return {
      status: 'update-available',
      currentVersion,
      latestVersion: info.version,
      apkUrl: info.apkUrl,
    };
  }
  return {
    status: 'up-to-date',
    currentVersion,
    latestVersion: info.version,
  };
}

type Fetcher = (url: string) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

/**
 * Fetches the latest `version.json` and evaluates it against
 * `currentVersion`. Never throws — network failures, HTTP errors and
 * malformed JSON all come back as `error` results.
 */
export async function checkForUpdate(
  currentVersion: string,
  fetcher: Fetcher = fetch,
): Promise<UpdateCheckResult> {
  let response: Awaited<ReturnType<Fetcher>>;
  try {
    response = await fetcher(LATEST_VERSION_JSON_URL);
  } catch {
    return { status: 'error', message: UPDATE_NETWORK_ERROR_MESSAGE };
  }
  if (!response.ok) {
    return { status: 'error', message: UPDATE_NETWORK_ERROR_MESSAGE };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await response.text());
  } catch {
    return { status: 'error', message: UPDATE_INFO_UNREADABLE_MESSAGE };
  }
  return evaluateUpdate(currentVersion, raw);
}
