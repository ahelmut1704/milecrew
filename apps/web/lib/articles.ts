import { tx, many, one } from '@milecrew/server';
/** Only 'published' articles are publicly listed/indexed; drafts/demos are visible by direct link with a banner + noindex. */
export const listArticles = (kind: string) => tx('service', (db) => many<any>(db, `select slug, title, summary, status, updated_at, verified_on from articles where kind = any($1) and locale='en' order by status='published' desc, updated_at desc`, [kind === 'blog' ? ['blog', 'comparison'] : [kind]]));
export const getArticle = (kind: string, slug: string) => tx('service', (db) => one<any>(db, `select * from articles where slug=$1 and kind = any($2) and locale='en'`, [slug, kind === 'blog' ? ['blog', 'comparison'] : [kind]]));
