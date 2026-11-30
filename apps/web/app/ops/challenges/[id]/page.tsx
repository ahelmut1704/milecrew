import { ChallengeAdmin } from '@/components/ChallengeAdmin';
import { getActor } from '@/lib/session';
import { Msg } from '../../Msg';
export const dynamic = 'force-dynamic';
export default async function Detail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const actor = (await getActor())!;
  return <><Msg searchParams={searchParams} /><ChallengeAdmin id={(await params).id} actor={actor} back="/ops/challenges" /></>;
}
