import type { NextConfig } from 'next';
import path from 'node:path';

const config: NextConfig = {
  transpilePackages: ['@milecrew/core', '@milecrew/server'],
  serverExternalPackages: ['pg'],
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  poweredByHeader: false,
  async headers() {
    // Native apps don't need CORS. CORS_ORIGIN is only for previewing the Expo app in a browser during development.
    const cors = process.env.CORS_ORIGIN ? [{ source: '/api/:path*', headers: [
      { key: 'Access-Control-Allow-Origin', value: process.env.CORS_ORIGIN },
      { key: 'Access-Control-Allow-Headers', value: 'authorization, content-type' },
      { key: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, OPTIONS' },
    ] }] : [];
    return [...cors, { source: '/(.*)', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Permissions-Policy', value: 'geolocation=(), camera=(), microphone=()' },
    ] }];
  },
};
export default config;
