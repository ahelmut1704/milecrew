import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { formatGoal, formatInstant, formatMoney, parseDistanceInput, zoneShortName } from '@milecrew/core';
import { api, API_URL } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Body, Button, Card, Chip, Display, Eyebrow, FinishTape, Loading, ErrorState, OfflineBanner, useTheme, s } from '@/components/ui';

const VIEW_TONE: Record<string, any> = { goal_cleared: 'ok', completed: 'ok', cancelled: 'bad', awaiting_review: 'warn', active: 'tape', open: 'plain' };

/** Challenge detail + join. Renders every state; rules, verification and privacy are shown before joining. */
export default function ChallengeScreen() {
  const { slug, invite, ref } = useLocalSearchParams<{ slug: string; invite?: string; ref?: string }>();
  const { t, tp, profile, signedIn, setPendingInvite } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [c, setC] = useState<any>(null);
  const [crew, setCrew] = useState<any[]>([]);
  const [err, setErr] = useState<{ message: string; code?: string } | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [joinErr, setJoinErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      const d = await api(`/api/challenges/${slug}${invite ? `?invite=${encodeURIComponent(invite)}` : ''}`);
      setC(d);
      if (d.goalOptions.length === 1) setGoal(d.goalOptions[0].id);
      if (d.enrollment) setCrew((await api(`/api/challenges/${slug}/crew`)).crew);
    } catch (e: any) { setErr({ message: e.message, code: e.code }); }
  }, [slug, invite]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (err) return <ScrollView contentContainerStyle={s.screen}>{err.code === 'not_found' ? <Card><Display size={28}>This challenge isn’t available</Display><Body muted>It may be private or the link may be wrong.</Body><Button label={t('today.findChallenge')} onPress={() => router.replace('/challenges')} /></Card> : <ErrorState message={err.message} onRetry={load} />}</ScrollView>;
  if (!c) return <Loading />;
  const u = profile.units, loc = profile.locale, tz = profile.timeZone;
  const e = c.enrollment;
  const parsed = custom ? parseDistanceInput(custom, loc, u) : null;
  const ready = (goal || (parsed?.ok && parsed.meters >= 1000)) && accept;

  async function join() {
    if (!signedIn) { setPendingInvite({ code: invite, ref }); router.push('/signin'); return; }
    setBusy(true); setJoinErr(null);
    try {
      const r = await api('/api/enrollments', { challengeId: c.id, goalOptionId: goal ?? undefined, customGoalM: !goal && parsed?.ok ? parsed.meters : undefined, acceptedRuleVersion: c.rule.version, inviteCode: invite, attributionCode: ref });
      setPendingInvite(null);
      if (r.needsPayment) await WebBrowser.openBrowserAsync(`${API_URL}/me/checkout/${r.enrollmentId}`); // paid sandbox checkout happens on the web
      await load();
    } catch (x: any) { setJoinErr(x.code === 'unavailable_in_market' ? `${x.message}. Free challenges are still open to you.` : x.message); } finally { setBusy(false); }
  }

  return (
    <ScrollView contentContainerStyle={s.screen}>
      <Stack.Screen options={{ title: '' }} />
      <OfflineBanner />
      {c.isTest && <Chip tone="test" label="Sandbox · test data" />}
      <View style={s.row}><Eyebrow>{c.host.name}</Eyebrow><Chip tone={VIEW_TONE[c.view] ?? 'plain'} label={t(`challenge.state.${c.view}` as any)} /></View>
      <Display size={38}>{c.title}</Display>
      {!!c.brief && <Body muted>{c.brief}</Body>}

      {e && (
        <Card>
          <Eyebrow>{t('today.commitment')} · {formatGoal(e.goalM, u, loc)}</Eyebrow>
          <FinishTape approvedM={e.approvedM} pendingM={e.pendingM} goalM={e.goalM} unit={u} locale={loc} />
          {e.pendingM > 0 && <Body>{t('activity.underReview')}</Body>}
          {['active', 'joined', 'goal_cleared'].includes(c.view) && e.status === 'active' && <Button kind="tape" label={`▶  ${t('today.startRun')}`} onPress={() => router.push('/run')} />}
          {['completed', 'missed'].includes(c.view) && <Button kind="tape" label={t('result.title')} onPress={() => router.push(`/result/${e.id}`)} />}
          {e.status === 'registered' && <Button label="Finish test-money checkout" onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/me/checkout/${e.id}`)} />}
        </Card>
      )}

      <Card>
        <Eyebrow>{t('challenge.starts')}</Eyebrow><Body>{formatInstant(c.startAt, tz, loc, { withZone: true })}</Body>
        <Eyebrow>{t('challenge.ends')}</Eyebrow><Body>{formatInstant(c.endAt, tz, loc, { withZone: true })}</Body>
        <Body muted>Same moment for everyone · host time {formatInstant(c.endAt, c.timeZone, loc)} {zoneShortName(new Date(c.endAt), c.timeZone, loc)}</Body>
        <Eyebrow>{t('challenge.goal')}</Eyebrow><Body>{c.goalOptions.map((g: any) => formatGoal(g.distanceM, u, loc)).join(' · ')}</Body>
        <Eyebrow>Runs that count</Eyebrow><Body>{c.acceptedSources.map((x: string) => t(`activity.source.${x}` as any)).join(' · ')}. Only movement after you join and before the end counts.</Body>
        <Eyebrow>{t('profile.privacy')}</Eyebrow><Body>Your crew sees your name and progress %. Routes are never shown.</Body>
        <Body muted>{tp('challenge.runners', c.runnerCount)}</Body>
      </Card>

      {c.pool && (
        <Card>
          <Chip tone="test" label="Test money" />
          <Body>Entry {formatMoney(c.pool.entryMinor, c.pool.currency, loc, { showCode: true })}. Clear the goal: entry back + equal share of forfeits after a {c.pool.feeBps / 100}% fee on forfeits. Miss it: entry forfeited. Nobody finishes or cancelled: full refund.</Body>
        </Card>
      )}
      {c.campaign && <Card><Eyebrow>{c.campaign.sponsor}</Eyebrow><Body>{c.campaign.reward}</Body>{c.campaign.kind === 'cause' && <Body muted>Projected {formatMoney(c.campaign.projectedMinor ?? 0, c.campaign.currency, loc, { showCode: true })} · confirmed {formatMoney(c.campaign.confirmedMinor, c.campaign.currency, loc, { showCode: true })} · sent {formatMoney(c.campaign.sentMinor, c.campaign.currency, loc, { showCode: true })}</Body>}{e && c.mode === 'sponsor' && <Body>{e.rewardEligible ? '✓ Eligible if you finish' : '○ Reward not available in your country'}</Body>}</Card>}

      {!e && c.view === 'open' && (
        <Card>
          <Display size={26}>{t('join.title')}</Display>
          <Body muted>{t('join.startWhenReady', { when: formatInstant(c.endAt, tz, loc, { withZone: true }) })}</Body>
          {new Date(c.startAt) < new Date() && <Body muted>{t('join.lateEntry')}</Body>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} accessibilityRole="radiogroup">
            {c.goalOptions.map((g: any) => {
              const on = goal === g.id;
              return (
                <Pressable key={g.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { setGoal(g.id); setCustom(''); }}
                  style={{ minWidth: 96, minHeight: 72, padding: 12, borderRadius: 14, borderWidth: 2, borderColor: on ? th.tape : th.ink, backgroundColor: on ? th.inverseBg : 'transparent' }}>
                  <Text style={{ color: on ? th.inverseInk : th.ink, fontSize: 30, fontWeight: '900' }}>{formatGoal(g.distanceM, u, loc).split(' ')[0]}</Text>
                  <Text style={{ color: on ? th.inverseInk : th.muted, fontWeight: '700' }}>{u}</Text>
                </Pressable>
              );
            })}
          </View>
          {c.mode === 'free' && <TextInput value={custom} onChangeText={(v) => { setCustom(v); setGoal(null); }} keyboardType="decimal-pad" placeholder={`${t('join.custom')} (${u})`} placeholderTextColor={th.muted} accessibilityLabel={t('join.custom')} style={{ borderWidth: 2, borderColor: th.ink, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, color: th.ink, fontSize: 17 }} />}
          {parsed && !parsed.ok && <Body style={{ color: '#A3261B' }}>{loc.startsWith('de') ? 'z. B. 7,5' : 'e.g. 7.5'}</Body>}
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: accept }} onPress={() => setAccept(!accept)} style={[s.row, { minHeight: 48 }]}>
            <Text style={{ fontSize: 24, color: th.ink }}>{accept ? '☑' : '☐'}</Text>
            <Text style={{ color: th.ink, flex: 1 }}>{t('join.rulesAccept', { version: c.rule?.version ?? 1 })}</Text>
          </Pressable>
          <Button kind="ghost" label={`${t('challenge.rules')} (v${c.rule?.version})`} onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/c/${c.slug}#rules`)} />
          <Button kind="tape" busy={busy} disabled={!ready} label={signedIn ? t('join.cta') : `${t('auth.emailTitle')} → ${t('join.cta')}`} onPress={join} />
          {joinErr && <Body style={{ color: '#A3261B' }}>{joinErr}</Body>}
        </Card>
      )}
      {!e && c.view === 'closed_to_entry' && <Card><Body>{t('join.closed')}</Body></Card>}
      {c.view === 'cancelled' && <Card><Body>{t('challenge.state.cancelled')}</Body></Card>}

      {e && crew.length > 0 && (
        <Card>
          <Eyebrow>{t('challenge.crew')}</Eyebrow>
          {crew.map((m, i) => (
            <View key={i} style={{ gap: 4 }} accessible accessibilityLabel={`${m.name}: ${m.finished ? t('today.cleared') : `${m.pct}%`}`}>
              <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={{ color: th.ink, fontWeight: m.isMe ? '900' : '500' }}>{m.name}</Text><Text style={{ color: th.ink }}>{m.finished ? `✓ ${t('today.cleared')}` : `${m.pct}%`}</Text></View>
              <View style={{ height: 6, backgroundColor: th.deep, borderRadius: 3 }}><View style={{ height: 6, width: `${m.pct}%`, backgroundColor: th.ink, borderRadius: 3 }} /></View>
            </View>
          ))}
          <Button kind="ghost" label={t('challenge.invite')} onPress={async () => { const r = await api('/api/invites', { slug: c.slug }); await Share.share({ message: r.url, url: r.url }); }} />
        </Card>
      )}
      {c.next && <Button kind="ghost" label={`${t('result.nextWeek')} →`} onPress={() => router.push(`/c/${c.next.slug}`)} />}
    </ScrollView>
  );
}
