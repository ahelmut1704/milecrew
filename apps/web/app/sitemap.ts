import type { MetadataRoute } from 'next';
import { brand } from '@milecrew/core';
import { tx, many } from '@milecrew/server';

/** Only public, non-test, published content. Private challenges, drafts, demo articles and test data are excluded. */
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = brand.webUrl;
  const [challenges, hosts, articles] = await tx('service', async (db) => [
    await many<any>(db, `select slug, coalesce(published_at, created_at) updated from challenges where visibility='public' and not is_test and status in ('published','active','review','finalized')`),
    await many<any>(db, `select distinct h.slug from host_profiles h join challenges c on c.host_id=h.id where c.visibility='public' and not c.is_test`),
    await many<any>(db, `select slug, kind, locale, updated_at from articles where status='published' and indexable`),
  ] as const);
  const altFor = (slug: string, kind: string) => {
    const locs = articles.filter((a) => a.slug === slug && a.kind === kind).map((a) => a.locale);
    return locs.length > 1 ? { languages: Object.fromEntries(locs.map((l) => [l, `${base}${l === 'en' ? '' : `/${l}`}/${kind}/${slug}`])) } : undefined;
  };
  return [
    { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/challenges`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${base}/help`, changeFrequency: 'weekly' },
    ...challenges.map((c) => ({ url: `${base}/c/${c.slug}`, lastModified: c.updated, changeFrequency: 'daily' as const })),
    ...hosts.map((h) => ({ url: `${base}/h/${h.slug}`, changeFrequency: 'weekly' as const })),
    ...articles.filter((a) => a.locale === 'en').map((a) => ({ url: `${base}/${a.kind === 'comparison' ? 'blog' : a.kind}/${a.slug}`, lastModified: a.updated_at, alternates: altFor(a.slug, a.kind) })),
  ];
}
