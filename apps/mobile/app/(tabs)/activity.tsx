import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDistance, formatDuration, formatInstant } from '@milecrew/core';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { flush, getQueue, onQueue, type QueuedRun } from '@/lib/queue';
import { Body, Button, Card, Chip, Display, Eyebrow, Loading, ErrorState, OfflineBanner, useTheme, s } from '@/components/ui';

const TONE: Record<string, any> = { accepted: 'ok', pending_review: 'warn', rejected: 'bad', submitted: 'plain' };
const GLYPH: Record<string, string> = { accepted: '✓', pending_review: '…', rejected: '✕', submitted: '↑' };

export default function Activity() {
  const { t, profile, signedIn } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [items, setItems] = useState<any[] | null>(null);
  const [queue, setQueue] = useState<QueuedRun[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [appealFor, setAppealFor] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    setErr(null); setQueue(await getQueue());
    if (!signedIn) return;
    try { setItems((await api('/api/me/activities')).activities); } catch (e: any) { if (e.code !== 'offline') setErr(e.message); }
  }, [signedIn]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => onQueue(setQueue), []);
  const u = profile.units, loc = profile.locale, tz = profile.timeZone;

  if (!signedIn) return <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}><View style={s.screen}><Display size={44}>{t('activity.title')}</Display><Button label={t('auth.emailTitle')} onPress={() => router.push('/signin')} /></View></SafeAreaView>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={s.screen}>
        <OfflineBanner />
        <Display size={44}>{t('activity.title')}</Display>
        {queue.map((q) => (
          <Card key={q.clientId}>
            <Chip tone="warn" glyph="☁" label={t('activity.status.queued')} />
            <Text style={{ color: th.ink, fontSize: 28, fontWeight: '900' }}>{formatDistance(q.payload.distanceM, u, loc)}</Text>
            <Body muted>{t('run.savedOffline')}{q.lastError ? ` (${q.lastError})` : ''}</Body>
            <Button kind="ghost" label={t('state.retry')} onPress={async () => { await flush(); load(); }} />
          </Card>
        ))}
        {err && <ErrorState message={err} onRetry={load} />}
        {!items && !err && <Loading />}
        {items?.length === 0 && queue.length === 0 && <Body muted>{t('activity.empty')}</Body>}
        {items?.map((a) => (
          <Card key={a.id}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Chip tone={TONE[a.status]} glyph={GLYPH[a.status]} label={t(`activity.status.${a.status}` as any)} />
              <Eyebrow>{t(`activity.source.${a.source}` as any)}</Eyebrow>
            </View>
            <Text style={{ color: th.ink, fontSize: 32, fontWeight: '900' }}>{formatDistance(a.distanceM, u, loc)}</Text>
            <Body muted>{formatInstant(a.startedAt, tz, loc)} · {formatDuration(a.movingS)}</Body>
            {a.status === 'pending_review' && <Body>{t('activity.underReview')}</Body>}
            {a.credits.filter((c: any) => c.creditedM > 0 && c.status !== 'void').map((c: any, i: number) => <Body key={i} muted>→ {c.challenge}: {formatDistance(c.creditedM, u, loc)} ({t(c.status === 'approved' ? 'progress.accepted' : 'progress.pending')})</Body>)}
            {a.status === 'rejected' && a.statusReason && <Body>{a.statusReason.replace(/_/g, ' ')}</Body>}
            {a.status === 'rejected' && !a.appealStatus && appealFor !== a.id && <Button kind="ghost" label={t('activity.appeal')} onPress={() => setAppealFor(a.id)} />}
            {appealFor === a.id && (
              <View style={{ gap: 8 }}>
                <TextInput multiline value={msg} onChangeText={setMsg} accessibilityLabel={t('activity.appeal')} style={{ borderWidth: 2, borderColor: th.ink, borderRadius: 10, minHeight: 80, padding: 10, color: th.ink }} />
                <Button label={t('common.continue')} disabled={msg.trim().length < 5} onPress={async () => { await api('/api/appeals', { activityId: a.id, message: msg }); setAppealFor(null); setMsg(''); load(); }} />
              </View>
            )}
            {a.appealStatus && <Body muted>{a.appealStatus === 'open' ? t('activity.appealSent') : `Appeal ${a.appealStatus}`}</Body>}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
