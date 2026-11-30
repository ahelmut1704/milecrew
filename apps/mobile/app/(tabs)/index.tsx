import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDistance, formatGoal, formatInstant, formatRemaining, brand } from '@milecrew/core';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { getQueue, onQueue } from '@/lib/queue';
import { loadRun } from '@/lib/recorder';
import { Body, Button, Card, Display, Eyebrow, FinishTape, Loading, ErrorState, OfflineBanner, useTheme, s, Chip } from '@/components/ui';

/** Today answers: what did I commit to, how far have I gone, how much time is left, what's next. */
export default function Today() {
  const { signedIn, profile, t, tp, ready } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [queued, setQueued] = useState(0);
  const [activeRun, setActiveRun] = useState(false);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setErr(null);
    try { setData(await api('/api/me/today')); } catch (e: any) { if (e.code !== 'offline') setErr(e.message); }
    setQueued((await getQueue()).length);
    setActiveRun(!!(await loadRun()));
  }, []);
  useFocusEffect(useCallback(() => { if (signedIn) load(); }, [signedIn, load]));
  useEffect(() => onQueue((q) => setQueued(q.length)), []);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(i); }, []);

  if (!ready) return <Loading />;
  if (!signedIn) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
        <ScrollView contentContainerStyle={s.screen}>
          <Eyebrow>{brand.name}</Eyebrow>
          <Display size={52}>{brand.tagline}</Display>
          <Body muted>Pick a distance you’ll actually run. Join a crew from anywhere. Everyone shares one deadline.</Body>
          <Button kind="tape" label={t('today.findChallenge')} onPress={() => router.push('/challenges')} />
          <Button kind="ghost" label={t('auth.emailTitle')} onPress={() => router.push('/signin')} />
        </ScrollView>
      </SafeAreaView>
    );
  }
  const list = (data?.enrollments ?? []).filter((e: any) => ['published', 'active'].includes(e.c_status) && ['active', 'registered'].includes(e.status));
  const e = list[0];
  const loc = profile.locale, u = profile.units, tz = profile.timeZone;
  const started = e && new Date(e.start_at).getTime() <= now;
  const until = e ? new Date(started ? e.end_at : e.start_at).getTime() - now : 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={s.screen} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        <OfflineBanner />
        {queued > 0 && <Card><Body>☁ {t('run.savedOffline')}</Body></Card>}
        {activeRun && <Button kind="tape" label={`● ${t('run.title')} — ${t('run.resume')}`} onPress={() => router.push('/run')} />}
        {err && <ErrorState message={err} onRetry={load} />}
        {!data && !err && <Loading />}
        {data && !e && (
          <Card>
            <Display size={30}>{t('today.noChallenge')}</Display>
            <Button kind="tape" label={t('today.findChallenge')} onPress={() => router.push('/challenges')} />
          </Card>
        )}
        {e && (
          <>
            <View style={{ gap: 6 }}>
              <Eyebrow>{e.host_name}</Eyebrow>
              <Display size={34}>{e.title}</Display>
            </View>
            <Card>
              <Eyebrow>{t('today.commitment')}</Eyebrow>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap' }} accessible accessibilityLabel={`${formatDistance(e.approved_m, u, loc)} ${t('today.ofGoal', { goal: formatGoal(e.goal_m, u, loc) })}`}>
                <Text maxFontSizeMultiplier={1.3} style={{ color: th.ink, fontSize: 88, lineHeight: 84, fontWeight: '900', letterSpacing: -3 }}>{formatDistance(e.approved_m, u, loc, { withUnit: false })}</Text>
                <Text style={{ color: th.ink, fontSize: 20, fontWeight: '800', marginLeft: 6, marginBottom: 10 }}>{t('today.ofGoal', { goal: formatGoal(e.goal_m, u, loc) })}</Text>
              </View>
              <FinishTape approvedM={e.approved_m} pendingM={e.pending_m} goalM={e.goal_m} unit={u} locale={loc} />
              {e.approved_m >= e.goal_m ? <Chip tone="ok" glyph="✓" label={t('today.cleared')} /> : <Body>{t('today.left', { distance: formatDistance(e.goal_m - e.approved_m, u, loc) })}</Body>}
              {e.pending_m > 0 && <Body muted>{t('activity.underReview')}</Body>}
            </Card>
            <Card inverse>
              <Eyebrow color={th.dark ? '#555' : '#bbb'}>{started ? t('today.timeLeft', { time: '' }).trim() : t('today.startsIn', { when: '' }).trim()}</Eyebrow>
              <Text style={{ color: th.inverseInk, fontSize: 44, fontWeight: '900', letterSpacing: -1 }}>{formatRemaining(until, loc)}</Text>
              <Text style={{ color: th.inverseInk, opacity: 0.85 }}>{t('today.deadline', { when: formatInstant(e.end_at, tz, loc, { withZone: true }) })}</Text>
            </Card>
            {e.status === 'registered' ? <Card><Body>Finish your test-money checkout on the web to activate this entry.</Body></Card> : (
              <Button kind="tape" testID="start-run" label={`▶  ${t('today.startRun')}`} onPress={() => router.push('/run')} />
            )}
            <Body muted>{tp('today.crewDone', e.crew_done, { total: e.crew_total })}</Body>
            <Button kind="ghost" label={t('challenge.crew')} onPress={() => router.push(`/c/${e.slug}`)} />
            {list.length > 1 && list.slice(1).map((x: any) => <Button key={x.id} kind="ghost" label={`${x.title} · ${formatDistance(x.approved_m, u, loc)} / ${formatGoal(x.goal_m, u, loc)}`} onPress={() => router.push(`/c/${x.slug}`)} />)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
