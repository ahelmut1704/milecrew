import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDistance, formatDuration, formatPace } from '@milecrew/core';
import * as rec from '@/lib/recorder';
import { enqueueRun } from '@/lib/queue';
import { useSession } from '@/lib/session';
import { Body, Button, Card, Chip, Eyebrow, useTheme } from '@/components/ui';

type Gps = 'searching' | 'good' | 'weak' | 'denied';

/** Focused run screen: elapsed, distance, GPS state, pause/resume/finish. Survives restarts via persisted state. */
export default function RunScreen() {
  const { t, profile } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [perm, setPerm] = useState<rec.Permission | null>(null);
  const [run, setRun] = useState<rec.RunState | null>(null);
  const [recovered, setRecovered] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    (async () => {
      const existing = await rec.recover();
      if (existing) { setRun(existing); setRecovered(true); }
      setPerm(await rec.permissionStatus().catch(() => 'undetermined' as const));
    })();
    tick.current = setInterval(async () => { setNow(Date.now()); const r = await rec.loadRun(); if (r) setRun(r); }, 1000);
    return () => { if (tick.current) clearInterval(tick.current); };
  }, []);

  const st = run ? rec.stats(run, now) : { distanceM: 0, elapsedS: 0, movingS: 0 };
  const gps: Gps = perm === 'denied' ? 'denied' : !run?.lastFixAt || now - run.lastFixAt > 15_000 ? 'searching' : (run.lastAccuracy ?? 99) > 25 ? 'weak' : 'good';
  const gpsTone = { searching: 'warn', good: 'ok', weak: 'warn', denied: 'bad' } as const;
  const gpsGlyph = { searching: '◌', good: '●', weak: '◐', denied: '✕' };
  const u = profile.units, loc = profile.locale;

  async function begin(simulated = false) {
    if (!simulated) {
      const p = perm === 'granted' ? 'granted' : await rec.requestPermission();
      setPerm(p);
      if (p !== 'granted') return;
    }
    setRun(await rec.start({ simulated }));
  }
  async function finish() {
    const payload = await rec.finish();
    setRun(null);
    if (!payload) return;
    const r = await enqueueRun(payload);
    const res = r.results.find((x: any) => x.activity?.clientId === payload.clientId);
    if (!res) setResult({ ok: true, text: t('run.savedOffline') });
    else if (res.activity.status === 'pending_review') setResult({ ok: true, text: t('activity.underReview') });
    else if (res.activity.status === 'accepted') setResult({ ok: true, text: `✓ ${formatDistance(res.activity.distanceM, u, loc)} · ${t('activity.status.accepted')}` });
    else setResult({ ok: false, text: `${t('activity.status.rejected')}: ${res.activity.statusReason ?? ''}` });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, flexGrow: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Chip tone={gpsTone[gps]} glyph={gpsGlyph[gps]} label={t(`run.gps.${gps}`)} />
          {!run && <Button kind="ghost" label={t('common.back')} onPress={() => router.back()} style={{ minHeight: 44 }} />}
        </View>
        {recovered && run && <Card><Body>{t('run.recovered')}</Body></Card>}
        {run?.simulated && <Chip tone="test" label="Simulated (dev) — won’t count" />}

        <View style={{ flex: 1, justifyContent: 'center', gap: 8 }} accessible accessibilityLabel={`${t('run.distance')} ${formatDistance(st.distanceM, u, loc, { digits: 2 })}, ${t('run.elapsed')} ${formatDuration(st.elapsedS)}`}>
          <Eyebrow>{t('run.distance')}</Eyebrow>
          <Text maxFontSizeMultiplier={1.2} style={{ color: th.ink, fontSize: 112, lineHeight: 108, fontWeight: '900', letterSpacing: -4 }}>{formatDistance(st.distanceM, u, loc, { digits: 2, withUnit: false })}<Text style={{ fontSize: 28 }}> {u}</Text></Text>
          <View style={{ flexDirection: 'row', gap: 28, marginTop: 8 }}>
            <View><Eyebrow>{t('run.elapsed')}</Eyebrow><Text style={{ color: th.ink, fontSize: 36, fontWeight: '900' }}>{formatDuration(st.elapsedS)}</Text></View>
            <View><Eyebrow>{t('run.pace')}</Eyebrow><Text style={{ color: th.ink, fontSize: 36, fontWeight: '900' }}>{formatPace(st.distanceM, st.movingS, u) ?? '—'}</Text></View>
          </View>
          {run?.status === 'paused' && <Chip tone="warn" glyph="❚❚" label={t('run.paused')} />}
        </View>

        {result && <Card><Body>{result.text}</Body><Button label={t('tab.today')} onPress={() => router.replace('/')} /></Card>}

        {perm === 'denied' && !run && (
          <Card>
            <Body>{t('run.gps.deniedHelp')}</Body>
            {Platform.OS !== 'web' && <Button label={t('run.openSettings')} onPress={() => Linking.openSettings()} />}
            <Button kind="ghost" label={t('run.logManual')} onPress={() => Linking.openURL(`${process.env.EXPO_PUBLIC_API_URL ?? ''}/me/log`)} />
          </Card>
        )}
        {!run && !result && perm !== 'denied' && (
          <>
            {perm !== 'granted' && <Body muted>{t('run.permissionWhy')}</Body>}
            <Button kind="tape" testID="run-start" label={perm === 'granted' ? `▶  ${t('run.start')}` : t('run.allow')} onPress={() => begin(false)} style={{ minHeight: 72 }} />
            {__DEV__ && <Button kind="ghost" label="Simulate a run (dev only)" onPress={() => begin(true)} />}
          </>
        )}
        {run && (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {run.status === 'recording'
              ? <Button kind="ghost" label={`❚❚  ${t('run.pause')}`} onPress={async () => setRun(await rec.pause())} style={{ flex: 1, minHeight: 72 }} />
              : <Button kind="ghost" label={`▶  ${t('run.resume')}`} onPress={async () => setRun(await rec.resume())} style={{ flex: 1, minHeight: 72 }} />}
            <Button kind="tape" testID="run-finish" label={`■  ${t('run.finish')}`} onPress={finish} style={{ flex: 1, minHeight: 72 }} />
          </View>
        )}
        {run?.status === 'paused' && <Button kind="danger" label={t('run.discard')} onPress={async () => { await rec.discard(); setRun(null); }} />}
      </ScrollView>
    </SafeAreaView>
  );
}
