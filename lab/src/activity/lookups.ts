import { Resolver } from 'node:dns/promises';
import { addresses } from '../network.ts';

const names = [
  'jellyfin.org',
  'github.com',
  'docker.com',
  'debian.org',
  'wikipedia.org',
  'archive.org',
  'blender.org',
  'kernel.org',
  'doubleclick.net',
  'googleadservices.com',
  'ads.yahoo.com',
  'adservice.google.com',
  'missing.home.example',
];

export function startLookups(): void {
  const resolvers = [53, 5354].map((port) => {
    const resolver = new Resolver({ timeout: 2000, tries: 1 });
    resolver.setServers([`${addresses.docker}:${port}`]);
    return resolver;
  });
  setInterval(() => {
    const name = names[Math.floor(Math.random() * names.length)];
    for (const resolver of resolvers) resolver.resolve4(name).catch(() => {});
  }, 3000);
}
