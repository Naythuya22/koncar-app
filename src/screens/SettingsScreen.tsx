import { useFocusEffect } from '@react-navigation/native';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getAppSafetyBackupStore } from '../data/safetyBackupStore';
import { getAppRepository } from '../data/sqliteRepository';
import {
  BackupValidationError,
  exportData,
  importData,
} from '../services/backupService';
import { countNotes } from '../services/noteService';
import { getDataCounts, type DataCounts } from '../services/tripService';
import {
  downloadUpdateApk,
  openDownloadedApk,
} from '../services/updateDownload';
import {
  UPDATE_DOWNLOAD_ERROR_MESSAGE,
  checkForUpdate,
  type UpdateCheckResult,
} from '../services/updateService';
import { COLORS } from '../theme';

export default function SettingsScreen() {
  const [counts, setCounts] = useState<DataCounts | null>(null);
  const [noteCount, setNoteCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [updateCheck, setUpdateCheck] = useState<
    | { kind: 'idle' }
    | { kind: 'checking' }
    | { kind: 'done'; result: UpdateCheckResult }
  >({ kind: 'idle' });
  const [installState, setInstallState] = useState<
    | { kind: 'idle' }
    | { kind: 'downloading'; percent: number | null }
    | { kind: 'opening' }
    | { kind: 'error'; apkUrl: string }
  >({ kind: 'idle' });

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      setCounts(await getDataCounts(repo));
      setNoteCount(await countNotes(repo));
    } catch {
      setCounts(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const appName = Constants.expoConfig?.name ?? 'ကုန်ကားစာရင်း';
  const appVersion = Constants.expoConfig?.version ?? '';

  const handleExport = useCallback(async () => {
    setBusy('export');
    try {
      const repo = getAppRepository();
      await repo.init();
      const backup = await exportData(repo);
      const fileName = `koncar-backup-${backup.exportedAt.slice(0, 10)}.json`;
      const file = new File(Paths.cache, fileName);
      if (!file.exists) {
        file.create();
      }
      file.write(JSON.stringify(backup, null, 2));
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert(
          'Backup ထုတ်ပြီး',
          'ဒီ device မှာ share လုပ်လို့ မရပါ။ ဖိုင်ကို app cache ထဲမှာ သိမ်းထားပါတယ်။',
        );
        return;
      }
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'ကုန်ကားစာရင်း Backup',
        UTI: 'public.json',
      });
    } catch {
      Alert.alert('အဆင်မပြေပါ', 'Backup ထုတ်တာ မအောင်မြင်ပါ။ ထပ်ကြိုးစားပါ။');
    } finally {
      setBusy(null);
    }
  }, []);

  const runImport = useCallback(
    async (parsed: unknown) => {
      setBusy('import');
      try {
        const repo = getAppRepository();
        await repo.init();
        const result = await importData(
          repo,
          parsed,
          getAppSafetyBackupStore(),
        );
        await load();
        Alert.alert(
          'ပြန်သွင်းပြီးပါပြီ',
          `ခရီးစဉ် ${result.tripCount} ခု၊ မှတ်တမ်း ${result.expenseCount} ခု ပြန်သွင်းပြီးပါပြီ။`,
        );
      } catch (error) {
        if (error instanceof BackupValidationError) {
          Alert.alert('Backup ဖိုင် မမှန်ပါ', error.message);
        } else {
          Alert.alert(
            'အဆင်မပြေပါ',
            'Backup ပြန်သွင်းတာ မအောင်မြင်ပါ။ ထပ်ကြိုးစားပါ။',
          );
        }
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const handleCheckUpdate = useCallback(async () => {
    setUpdateCheck({ kind: 'checking' });
    const result = await checkForUpdate(appVersion);
    setUpdateCheck({ kind: 'done', result });
  }, [appVersion]);

  const handleInstallUpdate = useCallback(async (apkUrl: string) => {
    setInstallState({ kind: 'downloading', percent: null });
    try {
      const file = await downloadUpdateApk(apkUrl, (percent) => {
        setInstallState({ kind: 'downloading', percent });
      });
      setInstallState({ kind: 'opening' });
      await openDownloadedApk(file);
      setInstallState({ kind: 'idle' });
    } catch {
      setInstallState({ kind: 'error', apkUrl });
    }
  }, []);

  const handleInstallViaBrowser = useCallback(async (apkUrl: string) => {
    try {
      await Linking.openURL(apkUrl);
    } catch {
      Alert.alert(
        'အဆင်မပြေပါ',
        'Download link ဖွင့်လို့ မရပါ။ အင်တာနက် စစ်ပြီး ထပ်စစ်ပါ။',
      );
    }
  }, []);

  const handleImport = useCallback(async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      if (picked.canceled) {
        return;
      }
      const asset = picked.assets[0];
      const text = await new File(asset.uri).text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        Alert.alert(
          'Backup ဖိုင် မမှန်ပါ',
          'ရွေးထားတဲ့ဖိုင်က JSON backup ဖိုင် မဟုတ်ပါ။',
        );
        return;
      }
      Alert.alert(
        '⚠️ Data အားလုံး အစားထိုးမည်',
        'ရွေးထားတဲ့ backup ဖိုင်ထဲက data နဲ့ အခု app ထဲက data အားလုံးကို အစားထိုးပါမယ်။ အခု data ကိုတော့ app ထဲမှာ safety copy အဖြစ် အရင် သိမ်းထားပါမယ်။ ဆက်လုပ်မည်လား။',
        [
          { text: 'မလုပ်တော့ပါ', style: 'cancel' },
          {
            text: 'အစားထိုးမည်',
            style: 'destructive',
            onPress: () => {
              void runImport(parsed);
            },
          },
        ],
      );
    } catch {
      Alert.alert('အဆင်မပြေပါ', 'ဖိုင် ဖတ်တာ မအောင်မြင်ပါ။ ထပ်ကြိုးစားပါ။');
    }
  }, [runImport]);

  const updateAvailable =
    updateCheck.kind === 'done' &&
    updateCheck.result.status === 'update-available'
      ? updateCheck.result
      : null;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.appName}>🚛 {appName}</Text>
        <Text style={styles.appVersion}>Version {appVersion}</Text>
      </View>

      <Text style={styles.sectionTitle}>Data အကျဉ်းချုပ်</Text>
      <View style={styles.card}>
        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={styles.loader} />
        ) : (
          <>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>📋 ခရီးစဉ်</Text>
              <Text style={styles.rowValue}>{counts?.tripCount ?? 0} ခု</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>📝 မှတ်တမ်း</Text>
              <Text style={styles.rowValue}>
                {counts?.expenseCount ?? 0} ခု
              </Text>
            </View>
            <View style={[styles.row, styles.rowLast]}>
              <Text style={styles.rowLabel}>🗒️ မှတ်စု</Text>
              <Text style={styles.rowValue}>{noteCount} ခု</Text>
            </View>
          </>
        )}
      </View>

      <Text style={styles.sectionTitle}>Backup</Text>
      <View style={styles.card}>
        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.buttonPrimary,
            (pressed || busy !== null) && styles.buttonDimmed,
          ]}
          disabled={busy !== null}
          onPress={() => {
            void handleExport();
          }}
        >
          {busy === 'export' ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonPrimaryText}>📤 Backup ထုတ်မည်</Text>
          )}
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.buttonDanger,
            (pressed || busy !== null) && styles.buttonDimmed,
          ]}
          disabled={busy !== null}
          onPress={() => {
            void handleImport();
          }}
        >
          {busy === 'import' ? (
            <ActivityIndicator color={COLORS.expense} />
          ) : (
            <Text style={styles.buttonDangerText}>📥 Backup ပြန်သွင်းမည်</Text>
          )}
        </Pressable>
        <Text style={styles.backupHint}>
          ပြန်သွင်းရင် အခု data အားလုံး အစားထိုးခံရပါမယ်။ အစားမထိုးခင် အခု
          data ကို app ထဲမှာ safety copy အဖြစ် အလိုအလျောက် သိမ်းထားပါမယ်။
        </Text>
      </View>

      <Text style={styles.sectionTitle}>Update</Text>
      <View style={styles.card}>
        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.buttonPrimary,
            (pressed || updateCheck.kind === 'checking') &&
              styles.buttonDimmed,
          ]}
          disabled={updateCheck.kind === 'checking'}
          onPress={() => {
            void handleCheckUpdate();
          }}
        >
          {updateCheck.kind === 'checking' ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonPrimaryText}>🔄 Update စစ်ရန်</Text>
          )}
        </Pressable>
        {updateCheck.kind === 'done' &&
        updateCheck.result.status === 'up-to-date' ? (
          <Text style={styles.updateOkText}>
            ✅ နောက်ဆုံး version ပါ (Version {appVersion})
          </Text>
        ) : null}
        {updateCheck.kind === 'done' &&
        updateCheck.result.status === 'error' ? (
          <Text style={styles.updateErrorText}>{updateCheck.result.message}</Text>
        ) : null}
      </View>

      {updateAvailable ? (
        <View style={styles.updateBanner}>
          <Text style={styles.updateBannerText}>
            🆕 Version အသစ် ရှိတယ် — {updateAvailable.latestVersion}
            {'\n'}
            အခု သုံးနေတာ Version {updateAvailable.currentVersion} ပါ။
          </Text>
          {installState.kind === 'downloading' ||
          installState.kind === 'opening' ? (
            <View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width:
                        installState.kind === 'downloading' &&
                        installState.percent !== null
                          ? `${installState.percent}%`
                          : '100%',
                    },
                  ]}
                />
              </View>
              <Text style={styles.progressText}>
                {installState.kind === 'opening'
                  ? '📦 သွင်းရန် ဖွင့်နေတယ်…'
                  : installState.percent !== null
                    ? `⬇️ Download လုပ်နေတယ်… ${installState.percent}%`
                    : '⬇️ Download လုပ်နေတယ်…'}
              </Text>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.button,
                styles.buttonPrimary,
                pressed && styles.buttonDimmed,
              ]}
              onPress={() => {
                void handleInstallUpdate(updateAvailable.apkUrl);
              }}
            >
              <Text style={styles.buttonPrimaryText}>⬇️ အသစ် သွင်းမည်</Text>
            </Pressable>
          )}
          {installState.kind === 'error' ? (
            <View>
              <Text style={styles.updateErrorText}>
                {UPDATE_DOWNLOAD_ERROR_MESSAGE}
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.button,
                  styles.buttonGhost,
                  pressed && styles.buttonDimmed,
                ]}
                onPress={() => {
                  void handleInstallViaBrowser(installState.apkUrl);
                }}
              >
                <Text style={styles.buttonGhostText}>
                  🌐 Browser နဲ့ download လုပ်မည်
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.noteCard}>
        <Text style={styles.noteText}>
          ℹ️ Login ကို နောက် အဆင့် မှာ ထည့်မည်။
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 28 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  appName: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  appVersion: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginTop: 16,
    marginBottom: 8,
  },
  loader: { paddingVertical: 12 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 13, color: COLORS.text },
  rowValue: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  button: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  buttonPrimary: { backgroundColor: COLORS.primary },
  buttonPrimaryText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  buttonDanger: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: COLORS.expense,
    marginTop: 10,
  },
  buttonDangerText: { color: COLORS.expense, fontSize: 14, fontWeight: '800' },
  buttonDimmed: { opacity: 0.6 },
  backupHint: { fontSize: 12, color: COLORS.textMuted, marginTop: 10, lineHeight: 18 },
  noteCard: {
    backgroundColor: COLORS.selectedBg,
    borderRadius: 14,
    padding: 14,
    marginTop: 16,
  },
  noteText: { fontSize: 13, color: COLORS.primaryDark },
  updateOkText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.income,
    marginTop: 10,
  },
  updateErrorText: {
    fontSize: 13,
    color: COLORS.expense,
    marginTop: 10,
    lineHeight: 18,
  },
  updateBanner: {
    backgroundColor: COLORS.selectedBg,
    borderRadius: 14,
    padding: 14,
    marginTop: 12,
  },
  updateBannerText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.primaryDark,
    lineHeight: 20,
    marginBottom: 10,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
    marginTop: 8,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginTop: 10,
  },
  buttonGhostText: {
    color: COLORS.primary,
    fontWeight: '700',
    fontSize: 14,
  },
});
