import { createNativeStackNavigator } from '@react-navigation/native-stack';

import NoteEditScreen from '../screens/NoteEditScreen';
import NotesListScreen from '../screens/NotesListScreen';
import { COLORS } from '../theme';
import type { NotesStackParamList } from './types';

const Stack = createNativeStackNavigator<NotesStackParamList>();

export default function NotesStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.primary },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '800' },
      }}
    >
      <Stack.Screen
        name="NotesList"
        component={NotesListScreen}
        options={{ title: 'မှတ်စု' }}
      />
      <Stack.Screen
        name="NoteEdit"
        component={NoteEditScreen}
        options={{ title: 'မှတ်စု ပြင်/ရေး' }}
      />
    </Stack.Navigator>
  );
}
