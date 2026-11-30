import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useSession } from '@/lib/session';
import { useTheme } from '@/components/ui';

const glyph = (g: string) => ({ color }: { color: any }) => <Text style={{ color, fontSize: 18, fontWeight: '900' }}>{g}</Text>;
export default function TabsLayout() {
  const { t } = useSession();
  const th = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: th.ink, tabBarInactiveTintColor: th.muted, tabBarStyle: { backgroundColor: th.bg, borderTopColor: th.ink, borderTopWidth: 2, minHeight: 60 }, tabBarLabelStyle: { fontWeight: '800', fontSize: 12 }, sceneStyle: { backgroundColor: th.bg } }}>
      <Tabs.Screen name="index" options={{ title: t('tab.today'), tabBarIcon: glyph('◉') }} />
      <Tabs.Screen name="challenges" options={{ title: t('tab.challenges'), tabBarIcon: glyph('▦') }} />
      <Tabs.Screen name="activity" options={{ title: t('tab.activity'), tabBarIcon: glyph('≋') }} />
      <Tabs.Screen name="profile" options={{ title: t('tab.profile'), tabBarIcon: glyph('●') }} />
    </Tabs>
  );
}
