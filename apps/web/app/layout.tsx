import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { Archivo, Inter } from 'next/font/google';
import { brand } from '@milecrew/core';
import { Wordmark } from '@/components/ui';
import { getActor } from '@/lib/session';
import './globals.css';

const display = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-display', display: 'swap' });
const body = Inter({ subsets: ['latin'], variable: '--font-body', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(brand.webUrl),
  title: { default: `${brand.name} — weekly running challenges with your crew`, template: `%s · ${brand.name}` },
  description: 'Pick a weekly distance, join a crew, and finish before the shared deadline — wherever you live.',
  openGraph: { siteName: brand.name, type: 'website' },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F3EFE6' }, { media: '(prefers-color-scheme: dark)', color: '#0E0E0C' }], width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor().catch(() => null);
  const staff = actor && (actor.roles.includes('admin') || actor.roles.includes('reviewer') || actor.roles.includes('support') || actor.roles.includes('finance'));
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <a href="#main" className="sr-only">Skip to content</a>
        <header className="site-header">
          <div className="wrap">
            <Wordmark />
            <nav className="nav" aria-label="Main">
              <Link href="/challenges">Challenges</Link>
              <Link href="/help" className="hide-sm">Help</Link>
              {actor?.hostIds.length ? <Link href="/host" className="hide-sm">Host</Link> : null}
              {staff ? <Link href="/ops">Ops</Link> : null}
              {actor ? <Link href="/me">My week</Link> : <Link href="/signin">Sign in</Link>}
            </nav>
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="site-footer">
          <div className="wrap">
            <nav aria-label="Footer">
              <Link href="/challenges">Challenges</Link><Link href="/blog">Journal</Link><Link href="/help">Help</Link>
              <Link href="/legal/terms">Terms</Link><Link href="/legal/privacy">Privacy</Link><Link href="/legal/paid-challenge-rules">Paid challenge rules</Link>
              <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
            </nav>
            <p>{brand.name} is a working title. Run within your limits. Paid-entry pools are a sandbox using test money; rewards depend on your country.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
