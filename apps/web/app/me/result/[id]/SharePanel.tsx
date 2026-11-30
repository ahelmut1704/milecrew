'use client';
import { useState } from 'react';
import { api } from '@/components/ClientBits';

/** Sharing is explicit: nothing is public until the runner shares. The card has no map, no health data. */
export function SharePanel({ token, slug, isPublic }: { token: string; slug: string; isPublic: boolean }) {
  const [name, setName] = useState(false);
  const [format, setFormat] = useState<'story' | 'wide'>('story');
  const img = `/api/share/${token}?format=${format}${name ? '&name=1' : ''}`;
  const record = (channel: string) => api('/api/events', { name: 'share_export', challengeSlug: slug, props: { channel }, dedupeKey: `${token}:${channel}` }).catch(() => {});
  async function share() {
    const pageUrl = `${location.origin}/s/${token}`;
    try {
      const blob = await (await fetch(img)).blob();
      const file = new File([blob], `result-${format}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], url: isPublic ? pageUrl : undefined }); record(format); return; }
    } catch { /* fall through */ }
    if (navigator.share) { await navigator.share({ url: pageUrl }).catch(() => {}); record('link'); return; }
    await navigator.clipboard?.writeText(pageUrl); record('copy');
  }
  return (
    <div className="card flat stack" style={{ ['--s' as any]: '12px' }}>
      <h2 style={{ fontSize: 22 }}>Share card</h2>
      <div className="row" role="radiogroup" aria-label="Format">
        <label className="check"><input type="radio" checked={format === 'story'} onChange={() => setFormat('story')} />9:16 story</label>
        <label className="check"><input type="radio" checked={format === 'wide'} onChange={() => setFormat('wide')} />Link preview</label>
      </div>
      <div className={format === 'story' ? 'share-preview' : ''} style={format === 'wide' ? { border: '2px solid var(--ink)', borderRadius: 12, overflow: 'hidden' } : undefined}>
        <img src={img} alt="Your result card: distance, goal and crew completion. No map." />
      </div>
      <label className="check"><input type="checkbox" checked={name} onChange={(e) => setName(e.target.checked)} /> Show my display name</label>
      <p className="tiny muted" style={{ margin: 0 }}>No map, route, pace or health data. {isPublic ? 'Includes a link to join this challenge.' : 'Private crew name is hidden.'}</p>
      <div className="row"><button className="btn" onClick={share}>Share</button><a className="btn ghost small" href={img} download={`result-${format}.png`} onClick={() => record(`download_${format}`)}>Download</a></div>
    </div>
  );
}
