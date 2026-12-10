import { createNativeStackNavigator } from '@react-navigation/native-stack';

import EditIncomeScreen from '../screens/EditIncomeScreen';
import TripCreateScreen from '../screens/TripCreateScreen';
import TripDetailScreen from '../screens/TripDetailScreen';
import TripsListScreen from '../screens/TripsListScreen';
import { COLORS } from '../theme';
import type { TripsStackParamList } from './types';

const Stack = createNativeStackNavigator<TripsStackParamList>();

export default function TripsStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.primary },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '800' },
      }}
    >
      <Stack.Screen
        name="TripsList"
        component={TripsListScreen}
        options={{ title: 'ခရီးစဉ်' }}
      />
      <Stack.Screen
        name="TripCreate"
        component={TripCreateScreen}
        options={{ title: 'ခရီးစဉ် အသစ်' }}
      />
      <Stack.Screen
        name="TripDetail"
        component={TripDetailScreen}
        options={{ title: 'ခရီးစဉ် အသေးစိတ်' }}
      />
      <Stack.Screen
        name="EditIncome"
        component={EditIncomeScreen}
        options={{ title: 'ဝင်ငွေ ပြင်' }}
      />
    </Stack.Navigator>
  );
}
