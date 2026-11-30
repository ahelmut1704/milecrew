import React from 'react';

/** Tiny, safe markdown subset renderer (no raw HTML): headings, paragraphs, bold, italics, links, lists, tables, blockquotes. */
function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|_[^_]+_|\[[^\]]+\]\([^)\s]+\)|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('_')) out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      const href = /^(https?:\/\/|\/)/.test(mm[2]) ? mm[2] : '#';
      out.push(<a key={`${key}-${i++}`} href={href} rel={href.startsWith('http') ? 'nofollow noopener' : undefined}>{mm[1]}</a>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = source.replace(/\r/g, '').split(/\n{2,}/);
  return (
    <div className={className ?? 'prose'}>
      {blocks.map((b, bi) => {
        const lines = b.split('\n').filter((l) => l.length);
        if (!lines.length) return null;
        const k = `b${bi}`;
        const h = /^(#{1,3})\s+(.*)$/.exec(lines[0]);
        if (h && lines.length === 1) { const L = (`h${Math.min(3, h[1].length + 1)}`) as 'h2'; return <L key={k}>{inline(h[2], k)}</L>; }
        if (lines.every((l) => /^>\s?/.test(l))) {
          return <blockquote key={k}><Markdown source={lines.map((l) => l.replace(/^>\s?/, '')).join('\n\n')} className="" /></blockquote>;
        }
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) return <ul key={k}>{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\s*[-*]\s+/, ''), `${k}${i}`)}</li>)}</ul>;
        if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) return <ol key={k}>{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\s*\d+\.\s+/, ''), `${k}${i}`)}</li>)}</ol>;
        if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|'))) {
          const rows = lines.filter((l) => !/^\|\s*-/.test(l.trim())).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
          return <div className="table-wrap" key={k}><table><thead><tr>{rows[0].map((c, i) => <th key={i}>{inline(c, `${k}h${i}`)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i}>{inline(c, `${k}${ri}${i}`)}</td>)}</tr>)}</tbody></table></div>;
        }
        return <p key={k}>{lines.map((l, i) => <React.Fragment key={i}>{i > 0 && <br />}{inline(l, `${k}${i}`)}</React.Fragment>)}</p>;
      })}
    </div>
  );
}
