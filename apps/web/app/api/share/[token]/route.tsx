import { ImageResponse } from 'next/og';
import { brand, colors, formatDistance, formatGoal } from '@milecrew/core';
import { verifyShareToken, shareData, displayFont } from '@/lib/share';

/**
 * Result card image. format=story → 1080×1920 (9:16) with clean safe areas for platform UI (top 260px,
 * bottom 380px, sides 90px kept free of text). format=wide → 1200×630 link preview. Never includes a map.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyShareToken(token);
  if (!id) return new Response('not found', { status: 404 });
  const d = await shareData(id);
  if (!d) return new Response('not found', { status: 404 });
  const url = new URL(req.url);
  const story = url.searchParams.get('format') !== 'wide';
  const showName = url.searchParams.get('name') === '1';
  const u = d.units, loc = d.locale;
  const dist = formatDistance(d.approved_m, u, loc, { withUnit: false });
  const cleared = d.approved_m >= d.goal_m;
  const title = d.visibility === 'private' ? 'Private crew challenge' : d.title;
  const font = await displayFont();
  const W = story ? 1080 : 1200, H = story ? 1920 : 630;
  const F = font ? 'Archivo' : 'sans-serif';
  const pct = Math.min(1, d.approved_m / d.goal_m);
  const body = (
    <div style={{ width: W, height: H, background: colors.ink, color: colors.paper, display: 'flex', flexDirection: 'column', padding: story ? '260px 90px 380px' : '56px 64px', fontFamily: F }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: story ? 40 : 30, letterSpacing: 2 }}>
        <div style={{ width: story ? 46 : 34, height: story ? 46 : 34, borderRadius: 10, background: colors.paper, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ width: '80%', height: '22%', background: colors.tape, transform: 'rotate(-8deg)' }} /></div>
        <span>{brand.wordmark}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: story ? 120 : 28, flexGrow: 1 }}>
        <div style={{ display: 'flex', fontSize: story ? 44 : 30, color: colors.nightMuted, textTransform: 'uppercase', letterSpacing: 2 }}>{`${showName ? `${d.display_name} · ` : ''}${title}`}</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', marginTop: story ? 40 : 10 }}>
          <div style={{ display: 'flex', fontSize: story ? 330 : 190, lineHeight: 0.85, letterSpacing: -6 }}>{dist}</div>
          <div style={{ display: 'flex', fontSize: story ? 90 : 60, marginLeft: 18, marginBottom: story ? 30 : 16 }}>{u}</div>
        </div>
        <div style={{ display: 'flex', fontSize: story ? 52 : 34, marginTop: story ? 30 : 10 }}>{cleared ? `Goal cleared · ${formatGoal(d.goal_m, u, loc)}` : `This week · goal ${formatGoal(d.goal_m, u, loc)}`}</div>
        <div style={{ display: 'flex', marginTop: story ? 60 : 24, height: story ? 54 : 30, border: `4px solid ${colors.paper}`, borderRadius: 8, position: 'relative' }}>
          <div style={{ display: 'flex', width: `${pct * 86.9}%`, background: colors.paper }} />
          <div style={{ display: 'flex', position: 'absolute', left: '86.9%', top: -18, bottom: -18, width: 10, background: colors.tape }} />
        </div>
        <div style={{ display: 'flex', fontSize: story ? 40 : 26, marginTop: story ? 50 : 20, color: colors.nightMuted }}>{`${d.crew_done} of ${d.crew_total} in the crew finished · ${d.host}`}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: story ? 38 : 24, color: colors.tapeNight }}>
        <span>{d.visibility === 'public' ? `Run with us → ${brand.webUrl.replace(/^https?:\/\//, '')}/c/${d.slug}` : 'Run with your own crew'}</span>
      </div>
    </div>
  );
  return new ImageResponse(body, { width: W, height: H, fonts: font ? [{ name: 'Archivo', data: font, weight: 900, style: 'normal' }] : undefined, headers: { 'cache-control': 'public, max-age=300' } });
}
