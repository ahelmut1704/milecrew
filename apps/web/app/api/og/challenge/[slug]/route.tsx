import { ImageResponse } from 'next/og';
import { brand, colors, formatGoal, formatInstant } from '@milecrew/core';
import { tx, views } from '@milecrew/server';
import { displayFont } from '@/lib/share';

/** Link preview for a challenge. Private challenges render a generic invite card. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const invite = new URL(req.url).searchParams.get('invite');
  const c = await tx('service', (db) => views.publicChallenge(db, slug, { inviteCode: invite })).catch(() => null);
  const font = await displayFont();
  const F = font ? 'Archivo' : 'sans-serif';
  const goals = c ? c.goalOptions.map((g) => formatGoal(g.distanceM, 'km', 'en')).join(' · ') : '';
  const body = (
    <div style={{ width: 1200, height: 630, background: colors.paper, color: colors.ink, display: 'flex', flexDirection: 'column', padding: 64, fontFamily: F, border: `14px solid ${colors.ink}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 30, letterSpacing: 2 }}><span>{brand.wordmark}</span><span style={{ background: colors.tape, color: '#fff', padding: '4px 14px' }}>{c?.visibility === 'private' ? 'PRIVATE CREW' : 'WEEKLY CHALLENGE'}</span></div>
      <div style={{ display: 'flex', fontSize: 34, marginTop: 50, textTransform: 'uppercase' }}>{c ? c.host.name : ''}</div>
      <div style={{ display: 'flex', fontSize: 120, lineHeight: 0.9, textTransform: 'uppercase', marginTop: 10 }}>{c ? c.title : 'Weekly running challenge'}</div>
      <div style={{ display: 'flex', flexGrow: 1 }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 34 }}><span>{goals}</span><span>{c ? `Ends ${formatInstant(c.endAt, c.timeZone, 'en-GB', { withZone: true })}` : ''}</span></div>
    </div>
  );
  return new ImageResponse(body, { width: 1200, height: 630, fonts: font ? [{ name: 'Archivo', data: font, weight: 900, style: 'normal' }] : undefined });
}
