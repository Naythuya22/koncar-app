import {
  useFocusEffect,
  type CompositeNavigationProp,
  type RouteProp,
} from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  EXPENSE_LEG_LABELS,
  EXPENSE_TYPE_ICONS,
  EXPENSE_TYPE_LABELS,
  HOME_EXTRA_TYPE,
  TRIP_STATUS_LABELS,
} from '../constants';
import { getAppRepository } from '../data/sqliteRepository';
import type { Expense, Trip } from '../data/types';
import type { RootTabParamList, TripsStackParamList } from '../navigation/types';
import {
  completeTrip,
  deleteTrip,
  getTrip,
  getTripTotals,
  listExpenses,
  startTrip,
  updateTripNote,
  type TripTotals,
} from '../services/tripService';
import { COLORS } from '../theme';
import { formatKyat } from '../utils/format';

type Navigation = CompositeNavigationProp<
  NativeStackNavigationProp<TripsStackParamList, 'TripDetail'>,
  BottomTabNavigationProp<RootTabParamList>
>;

interface Props {
  navigation: Navigation;
  route: RouteProp<TripsStackParamList, 'TripDetail'>;
}

interface DayGroup {
  date: string;
  expenses: Expense[];
  expenseTotal: number;
}

export default function TripDetailScreen({ navigation, route }: Props) {
  const { tripId } = route.params;
  const [trip, setTrip] = useState<Trip | null>(null);
  const [totals, setTotals] = useState<TripTotals | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      const [t, tt, ex] = await Promise.all([
        getTrip(repo, tripId),
        getTripTotals(repo, tripId),
        listExpenses(repo, tripId),
      ]);
      setTrip(t);
      setTotals(tt);
      setExpenses(ex);
    } catch (e) {
      Alert.alert('ဖတ်၍မရပါ', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const dayGroups = useMemo<DayGroup[]>(() => {
    const byDate = new Map<string, Expense[]>();
    for (const e of expenses) {
      const list = byDate.get(e.date) ?? [];
      list.push(e);
      byDate.set(e.date, list);
    }
    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, dayExpenses]) => ({
        date,
        expenses: dayExpenses,
        expenseTotal: dayExpenses
          .filter((e) => e.type !== HOME_EXTRA_TYPE)
          .reduce((sum, e) => sum + e.amount, 0),
      }));
  }, [expenses]);

  async function runAction(action: () => Promise<void>) {
    try {
      setBusy(true);
      await action();
      await load();
    } catch (e) {
      Alert.alert('လုပ်ဆောင်၍မရပါ', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function confirmComplete() {
    if (!totals) return;
    Alert.alert(
      'ခရီးစဉ် ပြီးဆုံးမည်',
      `အမြတ်/အရှုံး: ${formatKyat(totals.profit)} ကျပ်\nပြီးဆုံးပါက နောက်ထပ် မှတ်တမ်း ထည့်နိုင်တော့မည် မဟုတ်ပါ။`,
      [
        { text: 'မလုပ်တော့', style: 'cancel' },
        {
          text: 'ပြီးဆုံးမည်',
          onPress: () => {
            void runAction(async () => {
              const repo = getAppRepository();
              await repo.init();
              await completeTrip(repo, tripId);
            });
          },
        },
      ],
    );
  }

  function confirmDelete() {
    Alert.alert(
      'ခရီးစဉ် ဖျက်မည်',
      'ဤခရီးစဉ်နှင့် မှတ်တမ်း အားလုံး ပျက်သွားမည်။ ပြန်ယူ၍ မရပါ။',
      [
        { text: 'မဖျက်တော့', style: 'cancel' },
        {
          text: 'ဖျက်မည်',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                const repo = getAppRepository();
                await repo.init();
                await deleteTrip(repo, tripId);
                navigation.goBack();
              } catch (e) {
                Alert.alert(
                  'ဖျက်၍မရပါ',
                  e instanceof Error ? e.message : undefined,
                );
              }
            })();
          },
        },
      ],
    );
  }

  if (loading || !trip || !totals) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.heroTripName}>
          {trip.name} · {TRIP_STATUS_LABELS[trip.status]}
        </Text>
        <Text style={styles.heroMeta}>
          👤 {trip.driverName} · 📅 {trip.startDate} စတင်
        </Text>
      </View>

      <View style={styles.noteHeaderRow}>
        <Text style={styles.sectionTitleInline}>📝 ခရီးစဉ် မှတ်ချက်</Text>
        {!editingNote ? (
          <Pressable
            onPress={() => {
              setNoteDraft(trip.note);
              setEditingNote(true);
            }}
          >
            <Text style={styles.noteEditLink}>
              {trip.note ? '✏️ ပြင်' : '＋ ထည့်'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.card}>
        {editingNote ? (
          <>
            <TextInput
              style={styles.noteInput}
              value={noteDraft}
              onChangeText={setNoteDraft}
              placeholder="ဒီခရီးစဉ်အကြောင်း မှတ်ထားချင်တာ…"
              placeholderTextColor={COLORS.textFaint}
              multiline
              textAlignVertical="top"
              autoFocus
            />
            <View style={styles.noteButtonRow}>
              <Pressable
                style={[styles.noteButton, styles.noteButtonCancel]}
                onPress={() => setEditingNote(false)}
              >
                <Text style={styles.noteButtonCancelText}>မလုပ်တော့</Text>
              </Pressable>
              <Pressable
                style={[styles.noteButton, styles.noteButtonSave]}
                disabled={busy}
                onPress={() =>
                  void runAction(async () => {
                    const repo = getAppRepository();
                    await repo.init();
                    await updateTripNote(repo, tripId, noteDraft.trim());
                    setEditingNote(false);
                  })
                }
              >
                <Text style={styles.noteButtonSaveText}>💾 သိမ်းမည်</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <Text style={trip.note ? styles.noteText : styles.noteEmpty}>
            {trip.note || 'မှတ်ချက် မရှိသေးပါ'}
          </Text>
        )}
      </View>

      {trip.status === 'active' ? (
        <Pressable
          style={styles.addRecordButton}
          onPress={() => navigation.navigate('Records', { tripId })}
        >
          <Text style={styles.addRecordButtonText}>＋ မှတ်တမ်း ထည့်မည်</Text>
        </Pressable>
      ) : null}

      <Text style={styles.sectionTitle}>
        💰 ခရီးစဉ် အမြတ် (ကားခ နဲ့ တွက်)
      </Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>📈 အတက်ကုန်</Text>
          <Text style={styles.rowValue}>{formatKyat(totals.incomeUp)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>📉 အဆင်းကုန်</Text>
          <Text style={styles.rowValue}>{formatKyat(totals.incomeDown)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>ကားခ ပေါင်း</Text>
          <Text style={[styles.rowValue, { color: COLORS.income }]}>
            {formatKyat(totals.freightIncome)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>ကုန်ကျ ပေါင်း</Text>
          <Text style={[styles.rowValue, { color: COLORS.expense }]}>
            {formatKyat(totals.totalExpense)}
          </Text>
        </View>
        <View style={[styles.row, styles.rowTotal]}>
          <Text style={styles.rowTotalLabel}>အမြတ် / အရှုံး</Text>
          <Text
            style={[
              styles.profitValue,
              totals.profit < 0 && styles.profitNegative,
            ]}
          >
            {formatKyat(totals.profit)} ကျပ်
          </Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>
        {EXPENSE_TYPE_ICONS[HOME_EXTRA_TYPE]}{' '}
        {EXPENSE_TYPE_LABELS[HOME_EXTRA_TYPE]} (ပေးငွေ ထဲ ပါ — ဝင်ငွေ မဟုတ်)
      </Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>
            ခရီးစဉ် အဆင့်
            {trip.homeExtraNote ? (
              <Text style={styles.rowNote}> ({trip.homeExtraNote})</Text>
            ) : null}
          </Text>
          <Text style={styles.rowValue}>
            {formatKyat(totals.homeExtraTrip)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>မှတ်တမ်းများ</Text>
          <Text style={styles.rowValue}>
            {formatKyat(totals.homeExtraExpenses)}
          </Text>
        </View>
        <View style={[styles.row, styles.rowTotal]}>
          <Text style={styles.rowTotalLabel}>အိမ်ကထပ်ပေး ပေါင်း</Text>
          <Text style={[styles.rowValue, styles.rowTotalValue]}>
            {formatKyat(totals.homeExtra)}
          </Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>
        🧾 ကားဆရာ ရှင်းတမ်း (ပေးငွေ + ကားခ နဲ့ တွက်)
      </Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>💸 ပေးငွေ ပေါင်း</Text>
          <Text style={styles.rowValue}>{formatKyat(totals.totalGiven)}</Text>
        </View>
        {totals.cashGiven > 0 && totals.homeExtra > 0 ? (
          <>
            <View style={styles.row}>
              <Text style={styles.rowSubLabel}>· ငွေပေး မှတ်တမ်း</Text>
              <Text style={styles.rowSubValue}>
                {formatKyat(totals.cashGiven)}
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.rowSubLabel}>· အိမ်ကထပ်ပေး</Text>
              <Text style={styles.rowSubValue}>
                {formatKyat(totals.homeExtra)}
              </Text>
            </View>
          </>
        ) : null}
        <View style={styles.row}>
          <Text style={styles.rowLabel}>🚕 ကားခ ကောက်ထား</Text>
          <Text style={styles.rowValue}>
            {formatKyat(totals.freightIncome)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowTotalLabel}>ကိုင်ထားငွေ ပေါင်း</Text>
          <Text style={styles.rowValue}>
            {formatKyat(totals.driverHeld)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>🧾 ကုန်ကျ ပေါင်း</Text>
          <Text style={[styles.rowValue, { color: COLORS.expense }]}>
            {formatKyat(totals.totalExpense)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>↩️ ပြန်အမ်း ပေါင်း</Text>
          <Text style={[styles.rowValue, { color: COLORS.balance }]}>
            {formatKyat(totals.totalReturned)}
          </Text>
        </View>
        <View style={[styles.row, styles.rowTotal]}>
          <Text style={styles.rowTotalLabel}>ကျန်ခြားချက်</Text>
          <Text style={[styles.rowValue, styles.rowTotalValue]}>
            {formatKyat(totals.settlement)} ကျပ်
          </Text>
        </View>
      </View>
      {totals.settlement === 0 ? (
        <View style={[styles.settlementStatus, styles.settlementOk]}>
          <Text style={styles.settlementOkText}>✅ စာရင်းကိုက် ✓</Text>
        </View>
      ) : totals.settlement > 0 ? (
        <View style={[styles.settlementStatus, styles.settlementPending]}>
          <Text style={styles.settlementPendingText}>
            💰 ကားဆရာ ဆီမှာ ပြန်အမ်းရန် ကျန်: {formatKyat(totals.settlement)}{' '}
            ကျပ်
          </Text>
        </View>
      ) : (
        <View style={[styles.settlementStatus, styles.settlementPending]}>
          <Text style={styles.settlementPendingText}>
            🧾 ကားဆရာ စိုက်ထားတာ — ပြန်ပေးရန် လို:{' '}
            {formatKyat(-totals.settlement)} ကျပ်
          </Text>
        </View>
      )}

      <Text style={styles.sectionTitle}>လုပ်ဆောင်ချက်များ</Text>
      <View style={styles.actionRow}>
        {trip.status === 'pending' ? (
          <Pressable
            style={[styles.actionButton, styles.actionPrimary]}
            disabled={busy}
            onPress={() =>
              void runAction(async () => {
                const repo = getAppRepository();
                await repo.init();
                await startTrip(repo, tripId);
              })
            }
          >
            <Text style={styles.actionPrimaryText}>🚀 စတင်မည်</Text>
          </Pressable>
        ) : null}
        {trip.status === 'active' ? (
          <Pressable
            style={[styles.actionButton, styles.actionPrimary]}
            disabled={busy}
            onPress={confirmComplete}
          >
            <Text style={styles.actionPrimaryText}>✅ ပြီးဆုံးမည်</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.actionButton, styles.actionNeutral]}
          disabled={busy}
          onPress={() => navigation.navigate('EditIncome', { tripId })}
        >
          <Text style={styles.actionNeutralText}>✏️ ဝင်ငွေ ပြင်</Text>
        </Pressable>
        <Pressable
          style={[styles.actionButton, styles.actionDanger]}
          disabled={busy}
          onPress={confirmDelete}
        >
          <Text style={styles.actionDangerText}>🗑 ဖျက်</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>မှတ်တမ်းများ</Text>
      {dayGroups.length === 0 ? (
        <Text style={styles.empty}>မှတ်တမ်း မရှိသေးပါ</Text>
      ) : (
        dayGroups.map((group) => (
          <View key={group.date}>
            <Text style={styles.dayHeader}>
              📅 {group.date} — ကုန်ကျ {formatKyat(group.expenseTotal)} ကျပ်
            </Text>
            <View style={styles.card}>
              {group.expenses.map((e) => {
                const isIncome = e.type === HOME_EXTRA_TYPE;
                return (
                  <View key={e.id} style={styles.row}>
                    <View style={styles.expenseMain}>
                      <Text style={styles.rowLabel}>
                        {EXPENSE_TYPE_ICONS[e.type]}{' '}
                        {EXPENSE_TYPE_LABELS[e.type]}
                      </Text>
                      <Text style={styles.expenseSub}>
                        {EXPENSE_LEG_LABELS[e.leg]}
                        {e.note ? ` · ${e.note}` : ''} · {e.time}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.rowValue,
                        {
                          color: isIncome ? COLORS.balance : COLORS.expense,
                        },
                      ]}
                    >
                      {isIncome ? '+' : '−'} {formatKyat(e.amount)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 28 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  heroCard: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  heroTripName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  heroMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  noteHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 8,
  },
  sectionTitleInline: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  noteEditLink: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  noteText: {
    fontSize: 13,
    color: COLORS.text,
    lineHeight: 20,
    paddingVertical: 10,
  },
  noteEmpty: {
    fontSize: 13,
    color: COLORS.textFaint,
    paddingVertical: 10,
  },
  noteInput: {
    fontSize: 14,
    color: COLORS.text,
    minHeight: 64,
    paddingVertical: 10,
  },
  noteButtonRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 10,
  },
  noteButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  noteButtonCancel: { backgroundColor: COLORS.badgeMutedBg },
  noteButtonCancelText: {
    color: COLORS.badgeMutedText,
    fontSize: 13,
    fontWeight: '800',
  },
  noteButtonSave: { backgroundColor: COLORS.primary },
  noteButtonSaveText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  profitValue: { fontSize: 17, fontWeight: '800', color: COLORS.balance },
  profitNegative: { color: COLORS.expense },
  rowSubLabel: { fontSize: 12, color: COLORS.textMuted, flex: 1 },
  rowSubValue: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
  addRecordButton: {
    backgroundColor: '#d97706',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 4,
  },
  addRecordButtonText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginTop: 14,
    marginBottom: 8,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowTotal: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 13, color: COLORS.text, flex: 1 },
  rowNote: { color: COLORS.textMuted, fontSize: 11 },
  rowValue: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  rowTotalLabel: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  rowTotalValue: { color: COLORS.primary, fontSize: 15 },
  actionRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  actionButton: {
    flexGrow: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  actionPrimary: { backgroundColor: COLORS.primary },
  actionPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  actionNeutral: { backgroundColor: COLORS.badgeMutedBg },
  actionNeutralText: { color: COLORS.badgeMutedText, fontSize: 13, fontWeight: '800' },
  actionDanger: { backgroundColor: '#fee2e2' },
  actionDangerText: { color: COLORS.expense, fontSize: 13, fontWeight: '800' },
  settlementStatus: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 10,
    alignItems: 'center',
  },
  settlementOk: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0' },
  settlementOkText: { fontSize: 14, fontWeight: '800', color: COLORS.balance },
  settlementPending: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  settlementPendingText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
    textAlign: 'center',
  },
  dayHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginTop: 12,
    marginBottom: 6,
  },
  expenseMain: { flex: 1, marginRight: 8 },
  expenseSub: { fontSize: 11, color: COLORS.textFaint, marginTop: 1 },
  empty: {
    textAlign: 'center',
    color: COLORS.textFaint,
    marginTop: 16,
    fontSize: 13,
  },
});
