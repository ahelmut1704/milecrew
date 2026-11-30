import { useCallback, useState } from 'react';
import { Image, ScrollView, Share, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { formatDistance, formatGoal } from '@milecrew/core';
import { api, API_URL } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Body, Button, Card, Display, FinishTape, Loading, s } from '@/components/ui';

/** Result + explicit share. The share card is aggregate only: distance, goal, crew completion. No map. */
export default function Result() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, profile } = useSession();
  const router = useRouter();
  const [e, setE] = useState<any>(null);
  const [next, setNext] = useState<any>(null);
  const [share, setShare] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { (async () => {
    const d = await api('/api/me/today');
    const en = d.enrollments.find((x: any) => x.id === id);
    setE(en);
    if (en) { const c = await api(`/api/challenges/${en.slug}`); setNext(c.next); }
    try { setShare((await api(`/api/share-token/${id}`)).token); } catch { /* sharing stays hidden if the token can't be fetched */ }
  })(); }, [id]));
  if (!e) return <Loading />;
  const u = profile.units, loc = profile.locale;
  const cleared = e.approved_m >= e.goal_m;
  return (
    <ScrollView contentContainerStyle={s.screen}>
      <Display size={44}>{t('result.title')}</Display>
      <Card>
        <Body>{cleared ? t('result.cleared', { distance: formatDistance(e.approved_m, u, loc), goal: formatGoal(e.goal_m, u, loc) }) : t('result.missed', { distance: formatDistance(e.approved_m, u, loc) })}</Body>
        <FinishTape approvedM={e.approved_m} pendingM={e.pending_m} goalM={e.goal_m} unit={u} locale={loc} />
      </Card>
      {!cleared && <Body muted>{t('result.freshStart')}</Body>}
      {share && <View style={{ alignItems: 'center' }}><Image accessibilityLabel="Result card: distance, goal and crew completion. No map." source={{ uri: `${API_URL}/api/share/${share}?format=story` }} style={{ width: 216, height: 384, borderRadius: 12 }} /></View>}
      {share && <Button label={t('result.share')} onPress={async () => { const url = `${API_URL}/s/${share}`; const r = await Share.share({ message: url, url }); if (r.action === Share.sharedAction) api('/api/events', { name: 'share_export', challengeSlug: e.slug, props: { channel: 'app' }, dedupeKey: `${share}:app` }).catch(() => {}); }} />}
      {next && <Button kind="tape" label={t('result.nextWeek')} onPress={() => router.push(`/c/${next.slug}`)} />}
    </ScrollView>
  );
}
