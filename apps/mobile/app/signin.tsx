import { useState } from 'react';
import { ScrollView, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '@/lib/api';
import { useSession, deviceDefaults } from '@/lib/session';
import { Body, Button, Display, Eyebrow, useTheme, s } from '@/components/ui';

/** Email one-time code. Works for account recovery and on a second device (same email, new code). */
export default function SignIn() {
  const { t, signIn, pendingInvite } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = { borderWidth: 2, borderColor: th.ink, borderRadius: 10, minHeight: 52, paddingHorizontal: 14, color: th.ink, fontSize: 18 } as const;
  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <Display size={36}>{t('auth.emailTitle')}</Display>
      <Body muted>{t('auth.emailHelp')}</Body>
      {step === 'email' ? (
        <>
          <Eyebrow>{t('auth.email')}</Eyebrow>
          <TextInput style={input} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" accessibilityLabel={t('auth.email')} />
          <Button kind="tape" busy={busy} disabled={!/.+@.+\..+/.test(email)} label={t('auth.sendCode')} onPress={async () => {
            setBusy(true); setErr(null);
            try { await api('/api/auth/request-code', { email: email.trim(), locale: deviceDefaults().locale }); setStep('code'); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
          }} />
        </>
      ) : (
        <>
          <Body>{t('auth.codeSent', { email })}</Body>
          <Eyebrow>{t('auth.code')}</Eyebrow>
          <TextInput style={input} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" accessibilityLabel={t('auth.code')} />
          <Button kind="tape" busy={busy} disabled={code.length !== 6} label={t('auth.verify')} onPress={async () => {
            setBusy(true); setErr(null);
            try {
              const d = deviceDefaults();
              const r = await api('/api/auth/verify', { email: email.trim(), code, locale: d.locale, timeZone: d.timeZone, units: d.units, deviceLabel: 'app' });
              await signIn(r.token);
              // Recover the original invite/challenge after sign-in
              if (pendingInvite?.code) router.replace(`/i/${pendingInvite.code}`); else router.back();
            } catch { setErr(t('auth.invalidCode')); } finally { setBusy(false); }
          }} />
          <Button kind="ghost" label={t('common.back')} onPress={() => setStep('email')} />
        </>
      )}
      {err && <Body style={{ color: '#A3261B' }}>{err}</Body>}
    </ScrollView>
  );
}
