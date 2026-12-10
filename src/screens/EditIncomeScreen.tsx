import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import FormField from '../components/FormField';
import { getAppRepository } from '../data/sqliteRepository';
import type { TripsStackParamList } from '../navigation/types';
import { getTrip, updateTripIncome } from '../services/tripService';
import { COLORS } from '../theme';
import { formatKyat, parseKyat } from '../utils/format';

type Props = NativeStackScreenProps<TripsStackParamList, 'EditIncome'>;

export default function EditIncomeScreen({ navigation, route }: Props) {
  const { tripId } = route.params;
  const [loading, setLoading] = useState(true);
  const [tripName, setTripName] = useState('');
  const [incomeUp, setIncomeUp] = useState('');
  const [incomeDown, setIncomeDown] = useState('');
  const [homeExtra, setHomeExtra] = useState('');
  const [homeExtraNote, setHomeExtraNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      const trip = await getTrip(repo, tripId);
      setTripName(trip.name);
      setIncomeUp(trip.incomeUp ? String(trip.incomeUp) : '');
      setIncomeDown(trip.incomeDown ? String(trip.incomeDown) : '');
      setHomeExtra(trip.homeExtra ? String(trip.homeExtra) : '');
      setHomeExtraNote(trip.homeExtraNote);
    } catch (e) {
      Alert.alert(
        'ဖတ်၍မရပါ',
        e instanceof Error ? e.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function save() {
    try {
      setSaving(true);
      const repo = getAppRepository();
      await repo.init();
      await updateTripIncome(repo, tripId, {
        incomeUp: parseKyat(incomeUp),
        incomeDown: parseKyat(incomeDown),
        homeExtra: parseKyat(homeExtra),
        homeExtraNote,
      });
      navigation.goBack();
    } catch (e) {
      Alert.alert(
        'သိမ်း၍မရပါ',
        e instanceof Error ? e.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  // Step 5: the preview total is freight only (ကားခ = အတက် + အဆင်း).
  // home_extra is ပေးငွေ, not income, so it is shown separately below.
  const freightTotal = parseKyat(incomeUp) + parseKyat(incomeDown);
  const homeExtraValue = parseKyat(homeExtra);

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.tripName}>{tripName}</Text>
      <FormField
        label="📈 အတက်ကုန် ဝင်ငွေ"
        value={incomeUp}
        onChangeText={setIncomeUp}
        placeholder="0"
        keyboardType="numeric"
        suffix="ကျပ်"
      />
      <FormField
        label="📉 အဆင်းကုန် ဝင်ငွေ"
        value={incomeDown}
        onChangeText={setIncomeDown}
        placeholder="0"
        keyboardType="numeric"
        suffix="ကျပ်"
      />
      <FormField
        label="🏠 အိမ်ကထပ်ပေး"
        value={homeExtra}
        onChangeText={setHomeExtra}
        placeholder="0"
        keyboardType="numeric"
        suffix="ကျပ်"
      />
      <FormField
        label="အိမ်ကထပ်ပေး မှတ်ချက်"
        value={homeExtraNote}
        onChangeText={setHomeExtraNote}
        placeholder="မှတ်ချက် (ရှိရင်)"
      />
      <Text style={styles.totalPreview}>
        ကားခ ပေါင်း (အတက် + အဆင်း): {formatKyat(freightTotal)} ကျပ်
      </Text>
      <Text style={styles.homeExtraNotePreview}>
        🏠 အိမ်ကထပ်ပေး {formatKyat(homeExtraValue)} ကျပ် — ဝင်ငွေ မဟုတ်,
        ပေးငွေ ထဲ ပါမယ်
      </Text>
      <Pressable
        style={[styles.saveButton, saving && styles.saveButtonDisabled]}
        onPress={() => void save()}
        disabled={saving}
      >
        <Text style={styles.saveButtonText}>💾 သိမ်းမည်</Text>
      </Pressable>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 40 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  tripName: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 14,
  },
  totalPreview: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.income,
    marginBottom: 6,
  },
  homeExtraNotePreview: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 14,
  },
  saveButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
