import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '@/lib/session';
import { useTheme } from '@/components/ui';
import '@/lib/recorder'; // registers the background location task at startup (required by TaskManager)

function Inner() {
  const th = useTheme();
  return (
    <>
      <StatusBar style={th.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerStyle: { backgroundColor: th.bg }, headerTintColor: th.ink, headerShadowVisible: false, contentStyle: { backgroundColor: th.bg }, headerTitleStyle: { fontWeight: '900' } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="run" options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="signin" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="c/[slug]" options={{ title: '' }} />
        <Stack.Screen name="result/[id]" options={{ title: '' }} />
        <Stack.Screen name="i/[code]" options={{ title: '' }} />
      </Stack>
    </>
  );
}
export default function Root() {
  return <SafeAreaProvider><SessionProvider><Inner /></SessionProvider></SafeAreaProvider>;
}
