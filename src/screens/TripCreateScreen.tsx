import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';

import FormField from '../components/FormField';
import { getAppRepository } from '../data/sqliteRepository';
import type { TripsStackParamList } from '../navigation/types';
import { createTrip } from '../services/tripService';
import { COLORS } from '../theme';
import { parseKyat, todayString } from '../utils/format';

type Props = NativeStackScreenProps<TripsStackParamList, 'TripCreate'>;

export default function TripCreateScreen({ navigation }: Props) {
  const [name, setName] = useState('');
  const [driverName, setDriverName] = useState('');
  const [startDate, setStartDate] = useState(todayString());
  const [incomeUp, setIncomeUp] = useState('');
  const [incomeDown, setIncomeDown] = useState('');
  const [homeExtra, setHomeExtra] = useState('');
  const [homeExtraNote, setHomeExtraNote] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim()) {
      Alert.alert('ခရီးစဉ် အမည် ထည့်ပါ');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())) {
      Alert.alert('စတင်ရက် ပုံစံ မမှန်ပါ (YYYY-MM-DD)');
      return;
    }
    try {
      setSaving(true);
      const repo = getAppRepository();
      await repo.init();
      await createTrip(repo, {
        name,
        driverName,
        startDate: startDate.trim(),
        incomeUp: parseKyat(incomeUp),
        incomeDown: parseKyat(incomeDown),
        homeExtra: parseKyat(homeExtra),
        homeExtraNote,
        note,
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
      <FormField
        label="ခရီးစဉ် အမည်"
        value={name}
        onChangeText={setName}
        placeholder="ဥပမာ: ရန်ကုန် – မန္တလေး"
      />
      <FormField
        label="မောင်းသူ"
        value={driverName}
        onChangeText={setDriverName}
        placeholder="ဥပမာ: ကိုအောင်"
      />
      <FormField
        label="စတင်ရက်"
        value={startDate}
        onChangeText={setStartDate}
        placeholder="YYYY-MM-DD"
      />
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
      <FormField
        label="📝 ခရီးစဉ် မှတ်ချက်"
        value={note}
        onChangeText={setNote}
        placeholder="ဒီခရီးစဉ်အကြောင်း မှတ်ထားချင်တာ (ရှိရင်)"
        multiline
      />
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
  saveButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
