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
  TextInput,
  View,
} from 'react-native';

import { getAppRepository } from '../data/sqliteRepository';
import type { NotesStackParamList } from '../navigation/types';
import {
  createNote,
  deleteNote,
  getNote,
  updateNote,
} from '../services/noteService';
import { COLORS } from '../theme';

type Props = NativeStackScreenProps<NotesStackParamList, 'NoteEdit'>;

export default function NoteEditScreen({ navigation, route }: Props) {
  const noteId = route.params?.noteId;
  const isEdit = typeof noteId === 'string';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!noteId) {
      return;
    }
    try {
      const repo = getAppRepository();
      await repo.init();
      const note = await getNote(repo, noteId);
      setTitle(note.title);
      setBody(note.body);
    } catch (e) {
      Alert.alert(
        'ဖတ်၍မရပါ',
        e instanceof Error ? e.message : undefined,
      );
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  }, [navigation, noteId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function save() {
    if (!title.trim() && !body.trim()) {
      Alert.alert('မှတ်စု ထည့်ပါ', 'ခေါင်းစဉ် သို့မဟုတ် စာသား တစ်ခုခု ထည့်ပါ။');
      return;
    }
    try {
      setSaving(true);
      const repo = getAppRepository();
      await repo.init();
      if (isEdit) {
        await updateNote(repo, noteId, { title, body });
      } else {
        await createNote(repo, { title, body });
      }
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

  function confirmDelete() {
    if (!noteId) {
      return;
    }
    Alert.alert('မှတ်စု ဖျက်မည်', 'ဒီမှတ်စု ပျက်သွားမည်။ ပြန်ယူ၍ မရပါ။', [
      { text: 'မဖျက်တော့', style: 'cancel' },
      {
        text: 'ဖျက်မည်',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              const repo = getAppRepository();
              await repo.init();
              await deleteNote(repo, noteId);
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
    ]);
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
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
        <Text style={styles.label}>ခေါင်းစဉ်</Text>
        <TextInput
          style={styles.titleInput}
          value={title}
          onChangeText={setTitle}
          placeholder="ခေါင်းစဉ် (ရှိရင်)"
          placeholderTextColor={COLORS.textFaint}
        />
        <Text style={styles.label}>စာသား</Text>
        <TextInput
          style={styles.bodyInput}
          value={body}
          onChangeText={setBody}
          placeholder="မှတ်ထားချင်တာ ရေးပါ…"
          placeholderTextColor={COLORS.textFaint}
          multiline
          textAlignVertical="top"
        />
        <Pressable
          style={[styles.saveButton, saving && styles.buttonDisabled]}
          onPress={() => void save()}
          disabled={saving}
        >
          <Text style={styles.saveButtonText}>💾 သိမ်းမည်</Text>
        </Pressable>
        {isEdit ? (
          <Pressable
            style={styles.deleteButton}
            onPress={confirmDelete}
            disabled={saving}
          >
            <Text style={styles.deleteButtonText}>🗑 ဖျက်မည်</Text>
          </Pressable>
        ) : null}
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
  label: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginBottom: 6,
  },
  titleInput: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
    marginBottom: 14,
  },
  bodyInput: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
    minHeight: 180,
    marginBottom: 14,
  },
  saveButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  saveButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  deleteButton: {
    backgroundColor: '#fee2e2',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  deleteButtonText: { color: COLORS.expense, fontSize: 14, fontWeight: '800' },
});
