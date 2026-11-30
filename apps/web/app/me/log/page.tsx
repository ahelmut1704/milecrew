import { redirect } from 'next/navigation';
import { getActor, viewerPrefs } from '@/lib/session';
import { ManualLog } from './ManualLog';
export const metadata = { robots: { index: false }, title: 'Log a run' };
export default async function Log({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const actor = await getActor();
  if (!actor) redirect('/signin?next=/me/log');
  const prefs = await viewerPrefs(actor);
  const { c } = await searchParams;
  return (
    <div className="wrap stack" style={{ paddingTop: 28, maxWidth: 560 }}>
      <span className="eyebrow">Self-reported run</span><h1 style={{ fontSize: 44 }}>Log a run manually</h1>
      <p className="muted">Self-reported runs are labelled separately from GPS runs. They count only for free challenges that accept them, and never for rewards or paid challenges.</p>
      <ManualLog units={prefs.units} locale={prefs.locale} back={c ? `/c/${c}` : '/me'} />
    </div>
  );
}
