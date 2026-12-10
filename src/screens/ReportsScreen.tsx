import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  EXPENSE_TYPE_ICONS,
  EXPENSE_TYPE_LABELS,
  type ExpenseType,
} from '../constants';
import { getAppRepository } from '../data/sqliteRepository';
import {
  categoryTotals,
  listTrips,
  monthlySummary,
  type MonthlySummary,
  type TripSummary,
} from '../services/tripService';
import { COLORS } from '../theme';
import { currentMonthString, formatKyat } from '../utils/format';

const BAR_AREA_HEIGHT = 120;

export default function ReportsScreen() {
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [summaries, setSummaries] = useState<TripSummary[]>([]);
  const [categories, setCategories] = useState<
    Partial<Record<ExpenseType, number>>
  >({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      const [ms, trips, cats] = await Promise.all([
        monthlySummary(repo, currentMonthString()),
        listTrips(repo),
        categoryTotals(repo),
      ]);
      setSummary(ms);
      setSummaries(trips);
      setCategories(cats);
    } catch (e) {
      Alert.alert('ဖတ်၍မရပါ', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Last 7 trips, oldest → newest for left-to-right bars. */
  const lastSeven = useMemo(
    () => summaries.slice(0, 7).reverse(),
    [summaries],
  );
  const maxAbs = useMemo(
    () =>
      Math.max(1, ...lastSeven.map((s) => Math.abs(s.totals.profit))),
    [lastSeven],
  );

  const categoryRows = useMemo(
    () =>
      (Object.entries(categories) as [ExpenseType, number][])
        .filter(([, amount]) => amount > 0)
        .sort((a, b) => b[1] - a[1]),
    [categories],
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>
        ဒီလ အကျဉ်းချုပ် ({summary?.month})
      </Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>ခရီးစဉ် အရေအတွက်</Text>
          <Text style={styles.rowValue}>{summary?.tripCount ?? 0} ခု</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>စုစုကားခ</Text>
          <Text style={[styles.rowValue, { color: COLORS.income }]}>
            {formatKyat(summary?.freightIncome ?? 0)} ကျပ်
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>စုစုကုန်ကျ</Text>
          <Text style={[styles.rowValue, { color: COLORS.expense }]}>
            {formatKyat(summary?.totalExpense ?? 0)} ကျပ်
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>ပေးငွေ ပေါင်း</Text>
          <Text style={styles.rowValue}>
            {formatKyat(summary?.totalGiven ?? 0)} ကျပ်
          </Text>
        </View>
        <View style={[styles.row, styles.rowLast]}>
          <Text style={styles.rowLabel}>စုစုအမြတ်</Text>
          <Text
            style={[
              styles.rowValue,
              {
                color:
                  (summary?.profit ?? 0) < 0
                    ? COLORS.expense
                    : COLORS.balance,
              },
            ]}
          >
            {formatKyat(summary?.profit ?? 0)} ကျပ်
          </Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>
        နောက်ဆုံး ခရီးစဉ် ၇ ခု · အမြတ် နှိုင်းယှဉ်
      </Text>
      <View style={styles.card}>
        {lastSeven.length === 0 ? (
          <Text style={styles.empty}>ပြသရန် ခရီးစဉ် မရှိသေးပါ</Text>
        ) : (
          <View style={styles.barRow}>
            {lastSeven.map((s) => {
              const profit = s.totals.profit;
              const heightPct =
                profit === 0
                  ? 0
                  : Math.max(6, (Math.abs(profit) / maxAbs) * 100);
              return (
                <View key={s.trip.id} style={styles.barCol}>
                  <Text style={styles.barValue}>
                    {formatKyat(profit)}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.bar,
                        {
                          height: `${heightPct}%`,
                          backgroundColor:
                            profit < 0 ? COLORS.expense : '#22c55e',
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.barLabel}>
                    {s.trip.startDate.slice(5)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <Text style={styles.sectionTitle}>ကုန်ကျ အများဆုံး အမျိုးအစား</Text>
      <View style={styles.card}>
        {categoryRows.length === 0 ? (
          <Text style={styles.empty}>မှတ်တမ်း မရှိသေးပါ</Text>
        ) : (
          categoryRows.map(([type, amount], idx) => (
            <View
              key={type}
              style={[
                styles.row,
                idx === categoryRows.length - 1 && styles.rowLast,
              ]}
            >
              <Text style={styles.rowLabel}>
                {EXPENSE_TYPE_ICONS[type]} {EXPENSE_TYPE_LABELS[type]}
              </Text>
              <Text style={styles.rowValue}>{formatKyat(amount)} ကျပ်</Text>
            </View>
          ))
        )}
      </View>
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
    paddingVertical: 6,
  },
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
  empty: {
    textAlign: 'center',
    color: COLORS.textFaint,
    paddingVertical: 14,
    fontSize: 13,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingTop: 8,
    paddingBottom: 4,
  },
  barCol: { flex: 1, alignItems: 'center', gap: 4 },
  barValue: { fontSize: 8, color: COLORS.textMuted, textAlign: 'center' },
  barTrack: {
    width: '100%',
    height: BAR_AREA_HEIGHT,
    justifyContent: 'flex-end',
  },
  bar: { width: '100%', borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  barLabel: { fontSize: 9, color: COLORS.textMuted },
});
