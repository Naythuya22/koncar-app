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

import { getAppRepository } from '../data/sqliteRepository';
import type { Note } from '../data/types';
import type { NotesStackParamList } from '../navigation/types';
import { listNotes } from '../services/noteService';
import { COLORS } from '../theme';

type Props = NativeStackScreenProps<NotesStackParamList, 'NotesList'>;

export default function NotesListScreen({ navigation }: Props) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const repo = getAppRepository();
      await repo.init();
      setNotes(await listNotes(repo));
    } catch {
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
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
      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={styles.content}
        ListEmptyComponent={
          <Text style={styles.empty}>
            မှတ်စု မရှိသေးပါ။ အောက်က ခလုတ်နဲ့ အသစ် ရေးနိုင်ပါတယ်။
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() =>
              navigation.navigate('NoteEdit', { noteId: item.id })
            }
          >
            <Text style={styles.cardTitle} numberOfLines={1}>
              {item.title || '(ခေါင်းစဉ် မရှိ)'}
            </Text>
            <Text style={styles.cardDate}>
              {item.updatedAt.slice(0, 10)}
            </Text>
            {item.body ? (
              <Text style={styles.cardBody} numberOfLines={2}>
                {item.body}
              </Text>
            ) : null}
          </Pressable>
        )}
      />
      <Pressable
        style={styles.addButton}
        onPress={() => navigation.navigate('NoteEdit')}
      >
        <Text style={styles.addButtonText}>＋ မှတ်စု အသစ်</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14, paddingBottom: 84 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  cardDate: { fontSize: 11, color: COLORS.textFaint, marginTop: 2 },
  cardBody: { fontSize: 13, color: COLORS.textMuted, marginTop: 6, lineHeight: 19 },
  empty: {
    textAlign: 'center',
    color: COLORS.textFaint,
    marginTop: 32,
    fontSize: 13,
    lineHeight: 20,
  },
  addButton: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  addButtonText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
