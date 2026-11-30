import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatGoal, formatInstant } from '@milecrew/core';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Body, Button, Card, Chip, Display, Eyebrow, Loading, ErrorState, OfflineBanner, useTheme, s } from '@/components/ui';

const MODE: Record<string, [string, any]> = { free: ['challenge.mode.free', 'plain'], sponsor: ['challenge.mode.sponsor', 'tape'], cause: ['challenge.mode.cause', 'tape'], paid: ['challenge.mode.paid', 'test'] };
export default function Challenges() {
  const { t, profile, signedIn } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [list, setList] = useState<any[] | null>(null);
  const [mine, setMine] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const load = useCallback(async () => {
    setErr(null);
    try {
      setList((await api('/api/challenges')).challenges);
      if (signedIn) setMine((await api('/api/me/today')).enrollments);
    } catch (e: any) { setErr(e.message); }
  }, [signedIn]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const joined = new Set(mine.map((m) => m.slug));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={s.screen}>
        <OfflineBanner />
        <Display size={44}>{t('tab.challenges')}</Display>
        <Card>
          <Eyebrow>Invite code</Eyebrow>
          <TextInput value={code} onChangeText={setCode} autoCapitalize="none" placeholder="e.g. southside-thu" placeholderTextColor={th.muted} accessibilityLabel="Invite code"
            style={{ borderWidth: 2, borderColor: th.ink, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, color: th.ink, fontSize: 17 }} />
          <Button kind="ghost" label={t('common.continue')} disabled={!code.trim()} onPress={() => router.push(`/i/${code.trim()}`)} />
        </Card>
        {err && <ErrorState message={err} onRetry={load} />}
        {!list && !err && <Loading />}
        {mine.length > 0 && <Eyebrow>{t('challenge.state.joined')}</Eyebrow>}
        {mine.map((m) => (
          <Pressable key={m.id} accessibilityRole="link" onPress={() => router.push(`/c/${m.slug}`)}>
            <Card><View style={s.row}><Chip label={t(`challenge.state.${m.status === 'completed' ? 'completed' : m.status === 'missed' ? 'missed' : m.c_status === 'cancelled' ? 'cancelled' : 'joined'}` as any)} tone={m.status === 'completed' ? 'ok' : 'plain'} /></View><Display size={24}>{m.title}</Display></Card>
          </Pressable>
        ))}
        {list && <Eyebrow>{t('challenge.state.open')}</Eyebrow>}
        {list?.filter((c) => !joined.has(c.slug)).map((c) => (
          <Pressable key={c.id} accessibilityRole="link" onPress={() => router.push(`/c/${c.slug}`)}>
            <Card>
              <View style={[s.row, { justifyContent: 'space-between' }]}><Eyebrow>{c.host_name}</Eyebrow><Chip label={t(MODE[c.mode][0] as any)} tone={MODE[c.mode][1]} /></View>
              <Display size={26}>{c.title}</Display>
              <Body muted>{t('challenge.goal')}: {(c.goals ?? []).map((g: number) => formatGoal(g, profile.units, profile.locale)).join(' · ')}</Body>
              <Text style={{ color: th.ink, fontWeight: '700' }}>{t('challenge.ends')}: {formatInstant(c.end_at, profile.timeZone, profile.locale, { withZone: true })}</Text>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
