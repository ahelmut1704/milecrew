import type { MetadataRoute } from 'next';
import { brand } from '@milecrew/core';
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/me', '/ops', '/host', '/i/', '/r/', '/s/', '/sandbox/', '/signin'] }], sitemap: `${brand.webUrl}/sitemap.xml` };
}
