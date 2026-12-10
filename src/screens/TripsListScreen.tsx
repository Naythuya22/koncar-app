import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { TRIP_STATUS_LABELS } from '../constants';
import { getAppRepository } from '../data/sqliteRepository';
import type { TripsStackParamList } from '../navigation/types';
import { listTrips, type TripSummary } from '../services/tripService';
import { COLORS } from '../theme';
import { formatKyat } from '../utils/format';

type Props = NativeStackScreenProps<TripsStackParamList, 'TripsList'>;

export default function TripsListScreen({ navigation }: Props) {
  const [summaries, setSummaries] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const repo = getAppRepository();
      await repo.init();
      setSummaries(await listTrips(repo));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Data ဖတ်၍မရပါ');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const grand = summaries.reduce(
    (acc, s) => ({
      freight: acc.freight + s.totals.freightIncome,
      expense: acc.expense + s.totals.totalExpense,
      profit: acc.profit + s.totals.profit,
    }),
    { freight: 0, expense: 0, profit: 0 },
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.sumRow}>
        <View style={styles.sumCard}>
          <Text style={[styles.sumNumber, { color: COLORS.income }]}>
            {formatKyat(grand.freight)}
          </Text>
          <Text style={styles.sumLabel}>စုစုကားခ (ကျပ်)</Text>
        </View>
        <View style={styles.sumCard}>
          <Text style={[styles.sumNumber, { color: COLORS.expense }]}>
            {formatKyat(grand.expense)}
          </Text>
          <Text style={styles.sumLabel}>စုစုကုန်ကျ (ကျပ်)</Text>
        </View>
        <View style={styles.sumCard}>
          <Text
            style={[
              styles.sumNumber,
              { color: grand.profit < 0 ? COLORS.expense : COLORS.balance },
            ]}
          >
            {formatKyat(grand.profit)}
          </Text>
          <Text style={styles.sumLabel}>အမြတ် (ကျပ်)</Text>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={summaries}
        keyExtractor={(item) => item.trip.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.empty}>ခရီးစဉ် မရှိသေးပါ</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.tripCard}
            onPress={() =>
              navigation.navigate('TripDetail', { tripId: item.trip.id })
            }
          >
            <View style={styles.tripHeader}>
              <View style={styles.tripHeaderText}>
                <Text style={styles.tripName}>{item.trip.name}</Text>
                <Text style={styles.tripMeta}>
                  👤 {item.trip.driverName} · 📅 {item.trip.startDate} စတင်
                </Text>
              </View>
              <View
                style={[
                  styles.badge,
                  item.trip.status === 'active'
                    ? styles.badgeActive
                    : styles.badgeMuted,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    item.trip.status === 'active'
                      ? styles.badgeTextActive
                      : styles.badgeTextMuted,
                  ]}
                >
                  {TRIP_STATUS_LABELS[item.trip.status]}
                </Text>
              </View>
            </View>
            <View style={styles.balanceRow}>
              <View>
                <Text style={styles.balanceLabel}>အမြတ်</Text>
                <Text
                  style={[
                    styles.balanceValue,
                    item.totals.profit < 0 && styles.balanceNegative,
                  ]}
                >
                  {formatKyat(item.totals.profit)} ကျပ်
                </Text>
              </View>
              <Text style={styles.tripMini}>
                ကားခ {formatKyat(item.totals.freightIncome)}
                {'\n'}ကုန်ကျ {formatKyat(item.totals.totalExpense)}
              </Text>
            </View>
          </Pressable>
        )}
      />

      <Pressable
        style={styles.createButton}
        onPress={() => navigation.navigate('TripCreate')}
      >
        <Text style={styles.createButtonText}>＋ ခရီးစဉ် အသစ်</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  sumRow: { flexDirection: 'row', gap: 8, padding: 14, paddingBottom: 2 },
  sumCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  sumNumber: { fontSize: 14, fontWeight: '800' },
  sumLabel: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  error: { color: COLORS.expense, textAlign: 'center', marginTop: 10 },
  listContent: { padding: 14 },
  empty: {
    textAlign: 'center',
    color: COLORS.textFaint,
    marginTop: 40,
    fontSize: 14,
  },
  tripCard: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 14,
    marginBottom: 12,
  },
  tripHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  tripHeaderText: { flex: 1, marginRight: 8 },
  tripName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  tripMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeActive: { backgroundColor: COLORS.badgeActiveBg },
  badgeMuted: { backgroundColor: COLORS.badgeMutedBg },
  badgeText: { fontSize: 10, fontWeight: '700' },
  badgeTextActive: { color: COLORS.badgeActiveText },
  badgeTextMuted: { color: COLORS.badgeMutedText },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    borderStyle: 'dashed',
  },
  balanceLabel: { fontSize: 10, color: COLORS.textFaint, fontWeight: '700' },
  balanceValue: { fontSize: 20, fontWeight: '800', color: COLORS.balance },
  balanceNegative: { color: COLORS.expense },
  tripMini: { fontSize: 11, color: COLORS.textMuted, textAlign: 'right' },
  createButton: {
    marginHorizontal: 14,
    marginBottom: 14,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  createButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
