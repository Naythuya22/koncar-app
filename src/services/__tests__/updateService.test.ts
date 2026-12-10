import {
  LATEST_APK_URL,
  LATEST_VERSION_JSON_URL,
  UPDATE_INFO_UNREADABLE_MESSAGE,
  UPDATE_NETWORK_ERROR_MESSAGE,
  checkForUpdate,
  compareVersions,
  evaluateUpdate,
  parseLatestReleaseInfo,
  parseVersionParts,
} from '../updateService';

describe('parseVersionParts', () => {
  it('parses a plain x.y.z version', () => {
    expect(parseVersionParts('0.5.0')).toEqual([0, 5, 0]);
    expect(parseVersionParts('12.30.4')).toEqual([12, 30, 4]);
  });

  it('tolerates a leading v and surrounding spaces', () => {
    expect(parseVersionParts('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersionParts(' 1.2.3 ')).toEqual([1, 2, 3]);
  });

  it('rejects anything that is not exactly x.y.z', () => {
    expect(parseVersionParts('1.0')).toBeNull();
    expect(parseVersionParts('1.0.0.1')).toBeNull();
    expect(parseVersionParts('1.0.x')).toBeNull();
    expect(parseVersionParts('')).toBeNull();
    expect(parseVersionParts('latest')).toBeNull();
    expect(parseVersionParts(null)).toBeNull();
    expect(parseVersionParts(10203)).toBeNull();
    expect(parseVersionParts(undefined)).toBeNull();
  });
});

describe('compareVersions', () => {
  it('orders newer, equal and older versions', () => {
    expect(compareVersions('0.5.0', '0.4.1')).toBe(1);
    expect(compareVersions('0.4.1', '0.4.1')).toBe(0);
    expect(compareVersions('0.4.0', '0.4.1')).toBe(-1);
    expect(compareVersions('1.0.0', '0.99.99')).toBe(1);
  });

  it('compares numerically, not lexicographically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.9.10', '0.9.9')).toBe(1);
  });

  it('returns null when either side is invalid', () => {
    expect(compareVersions('0.5.0', 'abc')).toBeNull();
    expect(compareVersions('', '0.5.0')).toBeNull();
  });
});

describe('parseLatestReleaseInfo', () => {
  it('accepts the published version.json shape', () => {
    expect(
      parseLatestReleaseInfo({ version: '0.5.0', apkUrl: LATEST_APK_URL }),
    ).toEqual({ version: '0.5.0', apkUrl: LATEST_APK_URL });
  });

  it('keeps a custom https apkUrl from the payload', () => {
    const url = 'https://example.com/some/app.apk';
    expect(parseLatestReleaseInfo({ version: '2.0.0', apkUrl: url })).toEqual({
      version: '2.0.0',
      apkUrl: url,
    });
  });

  it('falls back to the fixed APK URL when apkUrl is missing or unusable', () => {
    expect(parseLatestReleaseInfo({ version: '2.0.0' })).toEqual({
      version: '2.0.0',
      apkUrl: LATEST_APK_URL,
    });
    expect(
      parseLatestReleaseInfo({ version: '2.0.0', apkUrl: 'http://x/y.apk' }),
    ).toEqual({ version: '2.0.0', apkUrl: LATEST_APK_URL });
    expect(
      parseLatestReleaseInfo({ version: '2.0.0', apkUrl: 42 }),
    ).toEqual({ version: '2.0.0', apkUrl: LATEST_APK_URL });
  });

  it('normalises a v-prefixed version', () => {
    expect(parseLatestReleaseInfo({ version: 'v0.6.0' })?.version).toBe('0.6.0');
  });

  it('rejects payloads without a valid version', () => {
    expect(parseLatestReleaseInfo(null)).toBeNull();
    expect(parseLatestReleaseInfo('0.5.0')).toBeNull();
    expect(parseLatestReleaseInfo([{ version: '0.5.0' }])).toBeNull();
    expect(parseLatestReleaseInfo({})).toBeNull();
    expect(parseLatestReleaseInfo({ apkUrl: LATEST_APK_URL })).toBeNull();
    expect(parseLatestReleaseInfo({ version: 'soon' })).toBeNull();
    expect(parseLatestReleaseInfo({ version: 500 })).toBeNull();
  });
});

describe('evaluateUpdate', () => {
  it('reports an update when the release is newer', () => {
    expect(evaluateUpdate('0.4.1', { version: '0.5.0' })).toEqual({
      status: 'update-available',
      currentVersion: '0.4.1',
      latestVersion: '0.5.0',
      apkUrl: LATEST_APK_URL,
    });
  });

  it('reports up-to-date when versions are equal', () => {
    expect(evaluateUpdate('0.5.0', { version: '0.5.0' })).toEqual({
      status: 'up-to-date',
      currentVersion: '0.5.0',
      latestVersion: '0.5.0',
    });
  });

  it('reports up-to-date when the installed app is newer than the release', () => {
    expect(evaluateUpdate('0.6.0', { version: '0.5.0' })).toEqual({
      status: 'up-to-date',
      currentVersion: '0.6.0',
      latestVersion: '0.5.0',
    });
  });

  it('turns malformed payloads into the Burmese unreadable error', () => {
    for (const raw of [null, undefined, 'junk', 42, [], {}, { version: 'x' }]) {
      expect(evaluateUpdate('0.4.1', raw)).toEqual({
        status: 'error',
        message: UPDATE_INFO_UNREADABLE_MESSAGE,
      });
    }
  });

  it('turns an unparsable current version into the same error', () => {
    expect(evaluateUpdate('', { version: '0.5.0' })).toEqual({
      status: 'error',
      message: UPDATE_INFO_UNREADABLE_MESSAGE,
    });
  });
});

describe('checkForUpdate', () => {
  const jsonFetcher = (body: unknown, ok = true, status = 200) =>
    jest.fn(async (url: string) => {
      expect(url).toBe(LATEST_VERSION_JSON_URL);
      return {
        ok,
        status,
        text: async () =>
          typeof body === 'string' ? body : JSON.stringify(body),
      };
    });

  it('returns update-available for a newer release over the wire', async () => {
    const result = await checkForUpdate(
      '0.4.1',
      jsonFetcher({ version: '0.5.0', apkUrl: LATEST_APK_URL }),
    );
    expect(result).toEqual({
      status: 'update-available',
      currentVersion: '0.4.1',
      latestVersion: '0.5.0',
      apkUrl: LATEST_APK_URL,
    });
  });

  it('returns up-to-date for the same version over the wire', async () => {
    const result = await checkForUpdate(
      '0.5.0',
      jsonFetcher({ version: '0.5.0', apkUrl: LATEST_APK_URL }),
    );
    expect(result.status).toBe('up-to-date');
  });

  it('maps an HTTP error to the network message without throwing', async () => {
    const result = await checkForUpdate(
      '0.4.1',
      jsonFetcher('Not Found', false, 404),
    );
    expect(result).toEqual({
      status: 'error',
      message: UPDATE_NETWORK_ERROR_MESSAGE,
    });
  });

  it('maps a rejected fetch to the network message without throwing', async () => {
    const failing = jest.fn(async () => {
      throw new Error('offline');
    });
    const result = await checkForUpdate('0.4.1', failing);
    expect(result).toEqual({
      status: 'error',
      message: UPDATE_NETWORK_ERROR_MESSAGE,
    });
  });

  it('maps a non-JSON body to the unreadable message without throwing', async () => {
    const result = await checkForUpdate('0.4.1', jsonFetcher('<html>404</html>'));
    expect(result).toEqual({
      status: 'error',
      message: UPDATE_INFO_UNREADABLE_MESSAGE,
    });
  });

  it('maps well-formed JSON with a bad shape to the unreadable message', async () => {
    const result = await checkForUpdate('0.4.1', jsonFetcher({ nope: true }));
    expect(result).toEqual({
      status: 'error',
      message: UPDATE_INFO_UNREADABLE_MESSAGE,
    });
  });
});
