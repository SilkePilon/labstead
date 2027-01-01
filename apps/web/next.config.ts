import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const server = process.env.LABSTEAD_SERVER ?? 'http://127.0.0.1:7456';
const proxied = ['/api/:path*', '/logos/:path*'];

const config: NextConfig = {
  ...(process.env.DIST ? { distDir: process.env.DIST } : {}),
  ...(process.env.NODE_ENV === 'production'
    ? { output: 'export' }
    : {
        rewrites: async () => [
          { source: '/agent', destination: '/' },
          ...proxied.map((source) => ({ source, destination: server + source })),
        ],
      }),
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
  transpilePackages: ['@labstead/sdk', '@labstead/protocol'],
  typescript: { ignoreBuildErrors: true },
  images: { unoptimized: true },
  compress: false,
  devIndicators: false,
  reactStrictMode: false,
  poweredByHeader: false,
};
export default config;
