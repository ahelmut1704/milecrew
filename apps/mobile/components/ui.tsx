import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useColorScheme, type ViewStyle, type TextStyle } from 'react-native';
import { colors, minTap, formatDistance, formatGoal, type DistanceUnit } from '@milecrew/core';
import { useSession } from '@/lib/session';

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return {
    dark,
    bg: dark ? colors.night : colors.paper, card: dark ? colors.nightCard : colors.card, ink: dark ? colors.nightText : colors.ink,
    muted: dark ? colors.nightMuted : colors.muted, line: dark ? colors.nightLine : colors.line, tape: dark ? colors.tapeNight : colors.tape,
    deep: dark ? '#22221E' : colors.paperDeep, inverseBg: dark ? colors.paper : colors.ink, inverseInk: dark ? colors.ink : colors.paper,
  };
}

export const Display = ({ children, size = 40, style }: { children: React.ReactNode; size?: number; style?: TextStyle }) => {
  const th = useTheme();
  return <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={[{ color: th.ink, fontSize: size, lineHeight: size * 0.98, fontWeight: '900', letterSpacing: -0.6, textTransform: 'uppercase' }, style]}>{children}</Text>;
};
export const Eyebrow = ({ children, color }: { children: React.ReactNode; color?: string }) => {
  const th = useTheme();
  return <Text style={{ color: color ?? th.muted, fontSize: 12, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' }}>{children}</Text>;
};
export const Body = ({ children, muted, style }: { children: React.ReactNode; muted?: boolean; style?: TextStyle }) => {
  const th = useTheme();
  return <Text style={[{ color: muted ? th.muted : th.ink, fontSize: 16, lineHeight: 22 }, style]}>{children}</Text>;
};

export function Button({ label, onPress, kind = 'primary', disabled, busy, style, testID }: { label: string; onPress: () => void; kind?: 'primary' | 'tape' | 'ghost' | 'danger'; disabled?: boolean; busy?: boolean; style?: ViewStyle; testID?: string }) {
  const th = useTheme();
  const bg = kind === 'tape' ? th.tape : kind === 'primary' ? th.inverseBg : 'transparent';
  const fg = kind === 'tape' ? '#fff' : kind === 'primary' ? th.inverseInk : kind === 'danger' ? colors.bad : th.ink;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [{ minHeight: Math.max(52, minTap), borderRadius: 999, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: 2, borderColor: kind === 'tape' ? th.tape : kind === 'danger' ? colors.bad : th.ink, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: 17, fontWeight: '800' }}>{label}</Text>}
    </Pressable>
  );
}

export function Card({ children, inverse, style }: { children: React.ReactNode; inverse?: boolean; style?: ViewStyle }) {
  const th = useTheme();
  return <View style={[{ backgroundColor: inverse ? th.inverseBg : th.card, borderColor: th.inverseBg, borderWidth: 2, borderRadius: 16, padding: 18, gap: 12 }, style]}>{children}</View>;
}

export function Chip({ label, glyph, tone = 'plain' }: { label: string; glyph?: string; tone?: 'plain' | 'ok' | 'warn' | 'bad' | 'tape' | 'test' }) {
  const th = useTheme();
  const map = { plain: [th.ink, 'transparent'], ok: [colors.ok, colors.okSoft], warn: [colors.warn, colors.warnSoft], bad: [colors.bad, colors.badSoft], tape: [th.tape, 'transparent'], test: ['#fff', '#7A2E9A'] } as const;
  const [fg, bg] = map[tone];
  return <View style={{ flexDirection: 'row', alignSelf: 'flex-start', borderRadius: 999, borderWidth: 1.5, borderColor: tone === 'plain' || tone === 'tape' ? fg : bg, backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 3 }}><Text style={{ color: fg, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' }}>{glyph ? `${glyph} ` : ''}{label}</Text></View>;
}

/** Finish tape: counted (solid), pending (hatched stripes), goal marker (tape). Not color-only: labelled legend. */
export function FinishTape({ approvedM, pendingM, goalM, unit, locale }: { approvedM: number; pendingM: number; goalM: number; unit: DistanceUnit; locale: string }) {
  const th = useTheme();
  const { t } = useSession();
  const max = Math.max(goalM * 1.15, approvedM + pendingM);
  const w = (m: number) => `${Math.min(100, (m / max) * 100)}%` as const;
  return (
    <View accessible accessibilityLabel={`${formatDistance(approvedM, unit, locale)} ${t('progress.accepted')}${pendingM ? `, ${formatDistance(pendingM, unit, locale)} ${t('progress.pending')}` : ''}, ${t('challenge.goal')} ${formatGoal(goalM, unit, locale)}`}>
      <View style={{ height: 30, borderWidth: 2, borderColor: th.ink, borderRadius: 6, backgroundColor: th.deep, overflow: 'visible', flexDirection: 'row' }}>
        <View style={{ width: w(approvedM), backgroundColor: th.ink }} />
        {pendingM > 0 && <View style={{ width: w(pendingM), flexDirection: 'row', overflow: 'hidden' }}>{Array.from({ length: 30 }).map((_, i) => <View key={i} style={{ width: 3, marginRight: 4, backgroundColor: th.ink, opacity: 0.55, transform: [{ skewX: '-30deg' }] }} />)}</View>}
        <View style={{ position: 'absolute', left: w(goalM), top: -8, bottom: -8, width: 6, marginLeft: -3, backgroundColor: th.tape }} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 }}>
        <Text style={{ color: th.ink, fontSize: 13 }}>■ {t('progress.accepted')} {formatDistance(approvedM, unit, locale)}</Text>
        {pendingM > 0 && <Text style={{ color: th.ink, fontSize: 13 }}>▨ {t('progress.pending')} {formatDistance(pendingM, unit, locale)}</Text>}
        <Text style={{ color: th.tape, fontSize: 13, fontWeight: '800' }}>▮ {formatGoal(goalM, unit, locale)}</Text>
      </View>
    </View>
  );
}

export function OfflineBanner() {
  const { online, t } = useSession();
  if (online) return null;
  return <View accessibilityRole="alert" style={{ backgroundColor: colors.warnSoft, padding: 10, borderRadius: 10 }}><Text style={{ color: colors.warn, fontWeight: '700' }}>⚠ {t('state.offline')}</Text></View>;
}
export function Loading() { const { t } = useSession(); const th = useTheme(); return <View style={{ padding: 32, alignItems: 'center', gap: 8 }}><ActivityIndicator color={th.ink} /><Body muted>{t('state.loading')}</Body></View>; }
export function ErrorState({ message, onRetry }: { message?: string; onRetry: () => void }) { const { t } = useSession(); return <Card><Body>{message ?? t('state.error')}</Body><Button kind="ghost" label={t('state.retry')} onPress={onRetry} /></Card>; }

export const s = StyleSheet.create({ screen: { padding: 16, gap: 16, paddingBottom: 48 }, row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' } });
