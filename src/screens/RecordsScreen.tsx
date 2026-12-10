import { useFocusEffect } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type ScrollViewInstance,
  type TextInputInstance,
  View,
} from 'react-native';

import {
  CASH_MOVEMENT_KINDS,
  CASH_MOVEMENT_KIND_ICONS,
  CASH_MOVEMENT_KIND_LABELS,
  EXPENSE_LEGS,
  EXPENSE_LEG_LABELS,
  EXPENSE_TYPES,
  EXPENSE_TYPE_ICONS,
  EXPENSE_TYPE_LABELS,
  HOME_EXTRA_TYPE,
  type CashMovementKind,
  type ExpenseLeg,
  type ExpenseType,
} from '../constants';
import { getAppRepository } from '../data/sqliteRepository';
import type { CashMovement, Expense } from '../data/types';
import type { RootTabParamList } from '../navigation/types';
import {
  addCashMovement,
  addExpense,
  deleteCashMovement,
  deleteExpense,
  getTripTotals,
  listCashMovements,
  listExpenses,
  listTrips,
  type TripSummary,
  type TripTotals,
} from '../services/tripService';
import { COLORS } from '../theme';
import { formatKyat, nowTimeString, parseKyat, todayString } from '../utils/format';

type Props = BottomTabScreenProps<RootTabParamList, 'Records'>;

const RECENT_LIMIT = 20;

type RecordMode = 'expense' | 'cash';

const RECORD_MODES: { value: RecordMode; label: string; icon: string }[] = [
  { value: 'expense', label: 'ကုန်ကျ', icon: '🧾' },
  { value: 'cash', label: 'ငွေစာရင်း', icon: '💰' },
];

export default function RecordsScreen({ route }: Props) {
  const [activeTrips, setActiveTrips] = useState<TripSummary[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [totals, setTotals] = useState<TripTotals | null>(null);
  const [recent, setRecent] = useState<Expense[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [mode, setMode] = useState<RecordMode>('expense');
  const [type, setType] = useState<ExpenseType>('fuel');
  const [leg, setLeg] = useState<ExpenseLeg>('up');
  const [kind, setKind] = useState<CashMovementKind>('given');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Step 5.3: tapping a category card (expense type, leg, or cash kind)
  // moves focus straight to the amount field so the numeric keyboard opens
  // and the owner can type immediately — no second tap on the field.
  // Deliberately NOT focused on mount/tab focus: the screen opens with a
  // default category preselected, but popping the keyboard up before the
  // owner has picked a trip/mode would be a surprise; focus follows the
  // owner's own selection taps only.
  const amountInputRef = useRef<TextInputInstance>(null);
  // Step 6.1: focusing the amount field opened the keyboard but left the
  // field below it — KeyboardAvoidingView shrinks the viewport, it does not
  // scroll. So when the amount field gains focus (card tap via focusAmount,
  // or a direct tap via onFocus), wait for the keyboard to settle, then
  // scroll the amount block to the top of the visible area; the note field,
  // live preview and save button sit directly under it and come into view
  // with it. amountSectionY is the block's Y offset inside the ScrollView
  // content, captured by onLayout (it shifts when the mode above it
  // changes, and onLayout re-fires then).
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const amountSectionYRef = useRef(0);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollAmountIntoView = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, amountSectionYRef.current - 8),
        animated: true,
      });
    }, 250);
  }, []);

  const cancelPendingScroll = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  useEffect(() => cancelPendingScroll, [cancelPendingScroll]);

  const focusAmount = useCallback(() => {
    amountInputRef.current?.focus();
    scrollAmountIntoView();
  }, [scrollAmountIntoView]);

  const loadTripData = useCallback(async (tripId: string) => {
    const repo = getAppRepository();
    await repo.init();
    const [tt, expenses, tripMovements] = await Promise.all([
      getTripTotals(repo, tripId),
      listExpenses(repo, tripId),
      listCashMovements(repo, tripId),
    ]);
    setTotals(tt);
    setRecent([...expenses].reverse().slice(0, RECENT_LIMIT));
    setMovements([...tripMovements].reverse().slice(0, RECENT_LIMIT));
  }, []);

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      const summaries = await listTrips(repo);
      const actives = summaries.filter((s) => s.trip.status === 'active');
      setActiveTrips(actives);
      setSelectedTripId((prev) => {
        const wanted = route.params?.tripId;
        if (wanted && actives.some((s) => s.trip.id === wanted)) {
          return wanted;
        }
        if (prev && actives.some((s) => s.trip.id === prev)) {
          return prev;
        }
        return actives.length > 0 ? actives[0].trip.id : null;
      });
    } catch (e) {
      Alert.alert('ဖတ်၍မရပါ', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [route.params?.tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useFocusEffect(
    useCallback(() => {
      if (selectedTripId) {
        void loadTripData(selectedTripId).catch((e) => {
          Alert.alert(
            'ဖတ်၍မရပါ',
            e instanceof Error ? e.message : undefined,
          );
        });
      } else {
        setTotals(null);
        setRecent([]);
        setMovements([]);
      }
    }, [selectedTripId, loadTripData]),
  );

  const amountValue = parseKyat(amount);
  // Live preview under the Step 5/5.1 semantics: a normal expense lowers the
  // trip's အမြတ်; a home_extra record is ပေးငွေ, so it moves the settlement
  // difference instead (profit does not change). Settlement itself comes
  // from totals (driverHeld − expenses − returned), so the previews below
  // stay correct by construction.
  const previewExpense = useMemo(() => {
    if (!totals) return null;
    if (type === HOME_EXTRA_TYPE) {
      return {
        label: 'ထည့်ပြီးရင် ရှင်းတမ်း ကွာခြားချက်',
        value: totals.settlement + amountValue,
      };
    }
    return { label: 'ထည့်ပြီးရင် အမြတ်', value: totals.profit - amountValue };
  }, [totals, type, amountValue]);
  const previewSettlement = useMemo(() => {
    if (!totals) return null;
    return kind === 'given'
      ? totals.settlement + amountValue
      : totals.settlement - amountValue;
  }, [totals, kind, amountValue]);

  async function save() {
    if (!selectedTripId) return;
    if (!Number.isInteger(amountValue) || amountValue <= 0) {
      Alert.alert('ငွေပမာဏ ထည့်ပါ');
      return;
    }
    try {
      setSaving(true);
      const repo = getAppRepository();
      await repo.init();
      if (mode === 'cash') {
        await addCashMovement(repo, selectedTripId, {
          date: todayString(),
          time: nowTimeString(),
          kind,
          amount: amountValue,
          note: note.trim(),
        });
      } else {
        await addExpense(repo, selectedTripId, {
          date: todayString(),
          time: nowTimeString(),
          type,
          leg,
          amount: amountValue,
          note: note.trim(),
        });
      }
      setAmount('');
      setNote('');
      await loadTripData(selectedTripId);
    } catch (e) {
      Alert.alert('သိမ်း၍မရပါ', e instanceof Error ? e.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  function confirmDeleteMovement(movement: CashMovement) {
    Alert.alert(
      'ငွေစာရင်း ဖျက်မည်',
      `${CASH_MOVEMENT_KIND_LABELS[movement.kind]} · ${formatKyat(movement.amount)} ကျပ် ဖျက်မည်။`,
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
                await deleteCashMovement(repo, movement.id);
                if (selectedTripId) {
                  await loadTripData(selectedTripId);
                }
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

  function confirmDelete(expense: Expense) {
    Alert.alert(
      'မှတ်တမ်း ဖျက်မည်',
      `${EXPENSE_TYPE_LABELS[expense.type]} · ${formatKyat(expense.amount)} ကျပ် ဖျက်မည်။`,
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
                await deleteExpense(repo, expense.id);
                if (selectedTripId) {
                  await loadTripData(selectedTripId);
                }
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

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  if (activeTrips.length === 0) {
    return (
      <View style={styles.centered}>
        <Text style={styles.emptyTitle}>🚀 သွားနေဆဲ ခရီးစဉ် မရှိသေးပါ</Text>
        <Text style={styles.emptySub}>
          မှတ်တမ်း ထည့်ဖို့ ခရီးစဉ် tab မှာ ခရီးစဉ် အရင် စတင်ပါ
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        ref={scrollViewRef}
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
      <Text style={styles.sectionTitle}>ခရီးစဉ် ရွေးပါ</Text>
      <View style={styles.tripPicker}>
        {activeTrips.map((s) => {
          const selected = s.trip.id === selectedTripId;
          return (
            <Pressable
              key={s.trip.id}
              style={[styles.tripChip, selected && styles.tripChipSelected]}
              onPress={() => setSelectedTripId(s.trip.id)}
            >
              <Text
                style={[
                  styles.tripChipText,
                  selected && styles.tripChipTextSelected,
                ]}
              >
                {s.trip.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.segment}>
        {RECORD_MODES.map((m) => {
          const selected = m.value === mode;
          return (
            <Pressable
              key={m.value}
              style={[styles.segmentItem, selected && styles.segmentItemSelected]}
              onPress={() => setMode(m.value)}
            >
              <Text
                style={[
                  styles.segmentText,
                  selected && styles.segmentTextSelected,
                ]}
              >
                {m.icon} {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'expense' ? (
        <>
          <Text style={styles.sectionTitle}>အမျိုးအစား ရွေးပါ</Text>
          <View style={styles.chipGrid}>
            {EXPENSE_TYPES.map((t) => {
              const selected = t.value === type;
              return (
                <Pressable
                  key={t.value}
                  style={[styles.chip, selected && styles.chipSelected]}
                  onPress={() => {
                    setType(t.value);
                    focusAmount();
                  }}
                >
                  <Text style={styles.chipIcon}>{t.icon}</Text>
                  <Text
                    style={[
                      styles.chipLabel,
                      selected && styles.chipLabelSelected,
                    ]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.segment}>
            {EXPENSE_LEGS.map((l) => {
              const selected = l === leg;
              return (
                <Pressable
                  key={l}
                  style={[
                    styles.segmentItem,
                    selected && styles.segmentItemSelected,
                  ]}
                  onPress={() => {
                    setLeg(l);
                    focusAmount();
                  }}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      selected && styles.segmentTextSelected,
                    ]}
                  >
                    {l === 'up' ? '📈' : '📉'} {EXPENSE_LEG_LABELS[l]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.sectionTitle}>ငွေ အမျိုးအစား ရွေးပါ</Text>
          <View style={styles.segment}>
            {CASH_MOVEMENT_KINDS.map((k) => {
              const selected = k.value === kind;
              return (
                <Pressable
                  key={k.value}
                  style={[
                    styles.segmentItem,
                    selected && styles.segmentItemSelected,
                  ]}
                  onPress={() => {
                    setKind(k.value);
                    focusAmount();
                  }}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      selected && styles.segmentTextSelected,
                    ]}
                  >
                    {k.icon} {k.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <View
        onLayout={(e) => {
          amountSectionYRef.current = e.nativeEvent.layout.y;
        }}
      >
        <Text style={styles.sectionTitle}>ငွေပမာဏ (ကျပ်)</Text>
        <TextInput
          ref={amountInputRef}
          style={styles.amountInput}
          value={amount}
          onChangeText={setAmount}
          onFocus={scrollAmountIntoView}
          onBlur={cancelPendingScroll}
          placeholder="0"
          placeholderTextColor={COLORS.textFaint}
          keyboardType="numeric"
        />
      </View>
      <TextInput
        style={styles.noteInput}
        value={note}
        onChangeText={setNote}
        placeholder={
          mode === 'cash'
            ? '📝 မှတ်ချက် — ဥပမာ: စထွက် ကြိုပေး'
            : '📝 မှတ်ချက် — ဥပမာ: ဒီဇယ် ၂၀ လီတာ'
        }
        placeholderTextColor={COLORS.textFaint}
      />

      {mode === 'expense' && previewExpense !== null ? (
        <View style={styles.preview}>
          <Text style={styles.previewLabel}>{previewExpense.label}</Text>
          <Text
            style={[
              styles.previewValue,
              previewExpense.value < 0 && styles.previewNegative,
            ]}
          >
            {formatKyat(previewExpense.value)} ကျပ်
          </Text>
        </View>
      ) : null}

      {mode === 'cash' && previewSettlement !== null ? (
        <View style={styles.preview}>
          <Text style={styles.previewLabel}>ထည့်ပြီးရင် ရှင်းတမ်း ကွာခြားချက်</Text>
          <Text
            style={[
              styles.previewValue,
              previewSettlement < 0 && styles.previewNegative,
            ]}
          >
            {formatKyat(previewSettlement)} ကျပ်
          </Text>
        </View>
      ) : null}

      <Pressable
        style={[styles.saveButton, saving && styles.saveButtonDisabled]}
        onPress={() => void save()}
        disabled={saving}
      >
        <Text style={styles.saveButtonText}>💾 သိမ်းမည်</Text>
      </Pressable>

      <Text style={styles.sectionTitle}>
        {mode === 'cash' ? 'မကြာသေးခင် ငွေစာရင်းများ' : 'မကြာသေးခင် မှတ်တမ်းများ'}
      </Text>
      {mode === 'cash' ? (
        movements.length === 0 ? (
          <Text style={styles.empty}>ငွေစာရင်း မရှိသေးပါ</Text>
        ) : (
          <View style={styles.card}>
            {movements.map((m) => {
              const isReturned = m.kind === 'returned';
              return (
                <View key={m.id} style={styles.recentRow}>
                  <View style={styles.recentMain}>
                    <Text style={styles.recentLabel}>
                      {CASH_MOVEMENT_KIND_ICONS[m.kind]}{' '}
                      {CASH_MOVEMENT_KIND_LABELS[m.kind]}
                    </Text>
                    <Text style={styles.recentSub}>
                      {m.date} · {m.time}
                      {m.note ? ` · ${m.note}` : ''}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.recentAmount,
                      { color: isReturned ? COLORS.balance : COLORS.expense },
                    ]}
                  >
                    {isReturned ? '+' : '−'} {formatKyat(m.amount)}
                  </Text>
                  <Pressable
                    style={styles.deleteButton}
                    onPress={() => confirmDeleteMovement(m)}
                  >
                    <Text style={styles.deleteButtonText}>🗑</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        )
      ) : recent.length === 0 ? (
        <Text style={styles.empty}>မှတ်တမ်း မရှိသေးပါ</Text>
      ) : (
        <View style={styles.card}>
          {recent.map((e) => {
            const isIncome = e.type === HOME_EXTRA_TYPE;
            return (
              <View key={e.id} style={styles.recentRow}>
                <View style={styles.recentMain}>
                  <Text style={styles.recentLabel}>
                    {EXPENSE_TYPE_ICONS[e.type]} {EXPENSE_TYPE_LABELS[e.type]}
                  </Text>
                  <Text style={styles.recentSub}>
                    {e.date} · {e.time} · {EXPENSE_LEG_LABELS[e.leg]}
                    {e.note ? ` · ${e.note}` : ''}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.recentAmount,
                    { color: isIncome ? COLORS.balance : COLORS.expense },
                  ]}
                >
                  {isIncome ? '+' : '−'} {formatKyat(e.amount)}
                </Text>
                <Pressable
                  style={styles.deleteButton}
                  onPress={() => confirmDelete(e)}
                >
                  <Text style={styles.deleteButtonText}>🗑</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 48 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    padding: 24,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    color: COLORS.textFaint,
    textAlign: 'center',
    marginTop: 6,
  },
  empty: {
    textAlign: 'center',
    color: COLORS.textFaint,
    marginTop: 8,
    fontSize: 13,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginTop: 12,
    marginBottom: 8,
  },
  tripPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tripChip: {
    backgroundColor: COLORS.card,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tripChipSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.selectedBg,
  },
  tripChipText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  tripChipTextSelected: { color: COLORS.primary },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    width: '31.5%',
    backgroundColor: COLORS.card,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  chipSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.selectedBg,
  },
  chipIcon: { fontSize: 18, marginBottom: 3 },
  chipLabel: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  chipLabelSelected: { color: COLORS.primary },
  segment: {
    flexDirection: 'row',
    backgroundColor: COLORS.border,
    borderRadius: 12,
    padding: 4,
    marginTop: 14,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  segmentItemSelected: { backgroundColor: COLORS.card },
  segmentText: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  segmentTextSelected: { color: COLORS.primary },
  amountInput: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
    color: COLORS.text,
  },
  noteInput: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 13,
    color: COLORS.text,
    marginTop: 10,
  },
  preview: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  previewLabel: { fontSize: 13, color: COLORS.text },
  previewValue: { fontSize: 15, fontWeight: '800', color: COLORS.balance },
  previewNegative: { color: COLORS.expense },
  saveButton: {
    backgroundColor: COLORS.balance,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  recentMain: { flex: 1, marginRight: 8 },
  recentLabel: { fontSize: 13, color: COLORS.text },
  recentSub: { fontSize: 11, color: COLORS.textFaint, marginTop: 1 },
  recentAmount: { fontSize: 13, fontWeight: '700' },
  deleteButton: { paddingHorizontal: 8, paddingVertical: 4, marginLeft: 4 },
  deleteButtonText: { fontSize: 15 },
});
