import { redirect } from 'next/navigation';
import { ChallengeAdmin } from '@/components/ChallengeAdmin';
import { getActor } from '@/lib/session';
import { Msg } from '../../../ops/Msg';
export const dynamic = 'force-dynamic';
export default async function HostChallenge({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const a = await getActor();
  if (!a) redirect('/signin');
  return <div className="wrap" style={{ paddingTop: 24 }}><Msg searchParams={searchParams} /><ChallengeAdmin id={(await params).id} actor={a} back="/host/challenges" /></div>;
}
