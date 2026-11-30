import Link from 'next/link';
import { redirect } from 'next/navigation';
import { tx, many } from '@milecrew/server';
import { brand } from '@milecrew/core';
import { getActor } from '@/lib/session';
import { CreateChallengeForm } from '@/components/ChallengeAdmin';
import { trackingLinkAction } from '../ops/actions';
import { ModeChip } from '@/components/ui';
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'Host console' };

export default async function Host() {
  const a = await getActor();
  if (!a) redirect('/signin?next=/host');
  if (!a.hostIds.length && !a.roles.includes('admin')) return (
    <div className="wrap stack" style={{ paddingTop: 32, maxWidth: 640 }}><h1 style={{ fontSize: 44 }}>Host a challenge</h1><p className="lede">Creators, clubs and friend groups can run weekly challenges for their people. Host profiles are approved by our team.</p><p>Email <a href={`mailto:${brand.supportEmail}?subject=Host%20application`}>{brand.supportEmail}</a> with your club or channel and we’ll set you up.</p></div>
  );
  const ids = a.roles.includes('admin') ? null : a.hostIds;
  const [hosts, list, links] = await tx('service', async (db) => [
    await many<any>(db, `select id, name, slug, can_publish from host_profiles where $1::uuid[] is null or id = any($1)`, [ids]),
    await many<any>(db, `select c.id, c.title, c.mode, c.status, c.start_at, c.slug from challenges c where $1::uuid[] is null or c.host_id = any($1) order by c.start_at desc`, [ids]),
    await many<any>(db, `select t.* from tracking_links t where $1::uuid[] is null or t.host_id = any($1)`, [ids]),
  ] as const);
  return (
    <div className="wrap stack" style={{ paddingTop: 28, ['--s' as any]: '20px' }}>
      <span className="eyebrow">{hosts.map((h: any) => h.name).join(' · ')}</span>
      <h1 style={{ fontSize: 48 }}>Host console</h1>
      <p className="muted">You see aggregate numbers only — never routes, payments or health data. {hosts.some((h: any) => !h.can_publish) && 'Drafts from hosts without publishing rights are reviewed by our team before going live.'}</p>
      <div className="table-wrap"><table><thead><tr><th>Challenge</th><th>Mode</th><th>Status</th><th>Starts (UTC)</th></tr></thead><tbody>{list.map((c: any) => <tr key={c.id}><td><Link href={`/host/challenges/${c.id}`}>{c.title}</Link></td><td><ModeChip mode={c.mode} /></td><td>{c.status}</td><td className="small">{new Date(c.start_at).toISOString().slice(0, 16)}</td></tr>)}</tbody></table></div>
      <CreateChallengeForm hosts={hosts} back="/host/challenges" />
      <div className="card flat stack">
        <h3>Tracking links for short-form posts</h3>
        <p className="small muted" style={{ margin: 0 }}>Put a distinct link in each video so you can compare which posts bring runners back for a second week.</p>
        <div className="table-wrap"><table><tbody>{links.map((l: any) => <tr key={l.code}><td><code>{brand.webUrl}/r/{l.code}</code></td><td>{l.channel}</td><td>{l.label}</td></tr>)}</tbody></table></div>
        <form action={trackingLinkAction} className="inline-form"><input type="hidden" name="back" value="/host" /><select name="hostId">{hosts.map((h: any) => <option key={h.id} value={h.id}>{h.name}</option>)}</select><select name="channel"><option value="shorts">YouTube Shorts</option><option value="tiktok">TikTok</option><option value="reels">Reels</option><option value="instagram">Instagram</option><option value="newsletter">Newsletter</option><option value="friend">Friends</option></select><input name="label" placeholder="Label, e.g. ‘Sunday 2.4 miles short’" required /><button className="btn small">Create link</button></form>
      </div>
    </div>
  );
}
