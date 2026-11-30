import { env } from '@milecrew/server';
import { SignInClient } from './SignInClient';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in', robots: { index: false } };
export default function SignIn() { return <SignInClient devHint={env.exposeDevTools} />; }
