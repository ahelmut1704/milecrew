import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Body, Button, Card, Display, Loading, s } from '@/components/ui';

const REASONS: Record<string, string> = { unknown: 'We couldn’t find this invite.', revoked: 'The host turned this invite off.', expired: 'This invite has expired.', used_up: 'This invite has been used up.', challenge_closed: 'Entry to this challenge has closed.', challenge_cancelled: 'This challenge was cancelled.' };

/** Deep link /i/<code>: keep the invite through sign-in, then open the challenge with it attached. */
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { setPendingInvite, t } = useSession();
  const router = useRouter();
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const r = await api(`/api/invites/${encodeURIComponent(code)}`);
        if (r.ok) { setPendingInvite({ code }); router.replace(`/c/${r.slug}?invite=${encodeURIComponent(code)}`); }
        else { setPendingInvite(null); setReason(r.reason); }
      } catch { setReason('unknown'); }
    })();
  }, [code]);
  if (!reason) return <Loading />;
  return <ScrollView contentContainerStyle={s.screen}><Card><Display size={28}>This link can’t be used</Display><Body>{REASONS[reason] ?? REASONS.unknown}</Body><Button kind="tape" label={t('today.findChallenge')} onPress={() => router.replace('/challenges')} /></Card></ScrollView>;
}
