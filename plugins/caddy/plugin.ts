import { definePlugin, machine, part, route } from '@labstead/sdk';
import { collectRoutes } from './src/collect.ts';
import { fields, read } from './src/read.ts';

export default definePlugin({
  id: 'caddy',
  name: 'Caddy',
  what: 'Addresses of apps, requests and errors',
  about: 'Shows which address leads to which app, how it is protected, and its requests and errors.',
  group: 'Network',
  popular: 41,
  logo: 'caddy',
  provides: { route },
  sees: [machine, part],
  rank: { route: 20 },
  finds: [
    { images: ['caddy', 'lucaslorentz/caddy-docker-proxy', 'serfriz/*', 'slothcroissant/caddy-cloudflaredns'] },
    { port: 2019, probe: { path: '/config/', contains: '"apps"' } },
  ],
  connect: {
    fields,
    guide: {
      get: 'About connecting',
      steps: [
        'Connect the Docker host, cluster or machine that runs Caddy first',
        'Leave all fields empty. The admin API is read inside the container',
        'To see requests, add *metrics* with *per_host* to the global options',
      ],
      access: 'Read only',
      why: 'The admin API has no login, so keep it closed to the network',
      docs: 'https://caddyserver.com/docs/api',
    },
    test: async (lab) => ({ name: 'Caddy', version: (await read(lab)).version }),
  },
  collect: {
    routes: { every: '1m', gives: ['route'], run: async (lab) => ({ route: await collectRoutes(lab) }) },
  },
});
