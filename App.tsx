import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { Image, Text } from 'react-native';

import NotesStack from './src/navigation/NotesStack';
import TripsStack from './src/navigation/TripsStack';
import type { RootTabParamList } from './src/navigation/types';
import AgentScreen from './src/screens/AgentScreen';
import RecordsScreen from './src/screens/RecordsScreen';
import ReportsScreen from './src/screens/ReportsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { COLORS } from './src/theme';

const Tab = createBottomTabNavigator<RootTabParamList>();

function tabIcon(icon: string) {
  return function TabIcon({ color }: { color: string }) {
    return <Text style={{ fontSize: 18, color }}>{icon}</Text>;
  };
}

function AgentTabIcon() {
  return (
    <Image
      source={require('./assets/agent-logo.png')}
      style={{ width: 22, height: 22, borderRadius: 6 }}
      resizeMode="contain"
    />
  );
}

export default function App() {
  return (
    <NavigationContainer>
      <StatusBar style="light" />
      <Tab.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.primary },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '800' },
          tabBarActiveTintColor: COLORS.primary,
          tabBarInactiveTintColor: COLORS.textFaint,
          tabBarLabelStyle: { fontWeight: '700' },
        }}
      >
        <Tab.Screen
          name="Trips"
          component={TripsStack}
          options={{
            title: 'ခရီးစဉ်',
            tabBarIcon: tabIcon('📋'),
            headerShown: false,
          }}
        />
        <Tab.Screen
          name="Records"
          component={RecordsScreen}
          options={{ title: 'မှတ်တမ်း', tabBarIcon: tabIcon('📝') }}
        />
        <Tab.Screen
          name="Notes"
          component={NotesStack}
          options={{
            title: 'မှတ်စု',
            tabBarIcon: tabIcon('🗒️'),
            headerShown: false,
          }}
        />
        <Tab.Screen
          name="Reports"
          component={ReportsScreen}
          options={{ title: 'အစီရင်ခံ', tabBarIcon: tabIcon('📊') }}
        />
        <Tab.Screen
          name="Agent"
          component={AgentScreen}
          options={{ title: 'Agent', tabBarIcon: AgentTabIcon }}
        />
        <Tab.Screen
          name="Settings"
          component={SettingsScreen}
          options={{ title: 'ဆက်တင်', tabBarIcon: tabIcon('⚙️') }}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
