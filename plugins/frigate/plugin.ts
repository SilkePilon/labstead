import { camera, definePlugin, stat } from '@labstead/sdk';
import { collectCameras, collectStats } from './src/collect.ts';
import { fields, signIn } from './src/options.ts';
import { record } from './src/record.ts';

const version = (text: string) => text.trim().replace(/-[0-9a-f]{7,}$/, '');

export default definePlugin({
  id: 'frigate',
  name: 'Frigate',
  what: 'Cameras, detections and recording',
  about:
    'Shows if cameras work and record, what they detected today and how fast the detector is. Never shows pictures.',
  group: 'Home',
  popular: 75,
  logo: 'frigate',
  provides: { camera, stat },
  finds: [
    {
      images: ['ghcr.io/blakeblackshear/frigate', 'blakeblackshear/frigate'],
      charts: ['frigate'],
      port: 8971,
      https: true,
      probe: { path: '/login', contains: '<title>Frigate</title>' },
    },
    { port: 5000, probe: { path: '/', contains: '<title>Frigate</title>' } },
  ],
  connect: {
    fields,
    cookies: true,
    headers: { 'X-Cache-Bypass': '1' },
    session: signIn,
    guide: {
      get: 'Create user',
      steps: [
        'Open *Settings*, then *Users*',
        'Select *Add User* and enter a name and a password',
        'Choose the role *viewer*, or *admin* to switch recording',
      ],
      access: 'Read only, or everything',
      open: { label: 'Open users', path: '/settings?page=users' },
      docs: 'https://docs.frigate.video/configuration/authentication',
    },
    test: async (lab) => {
      const { service } = await lab.get<{ service: { version: string } }>('/api/stats');
      const { role } = await lab.get<{ role?: string }>('/api/profile', { ok: [404] });
      const mayRecord = role === undefined || role === 'admin';
      return {
        name: 'Frigate',
        version: version(service.version),
        ...(mayRecord ? {} : { cannot: ['record', 'stopRecord'] }),
      };
    },
  },
  collect: {
    cameras: { every: '30s', gives: ['camera'], run: async (lab) => ({ camera: await collectCameras(lab) }) },
    stats: { every: '1m', gives: ['stat'], run: async (lab) => ({ stat: await collectStats(lab) }) },
  },
  actions: {
    record: { on: 'camera', run: (lab, { item }) => record(lab, item.id, true) },
    stopRecord: { on: 'camera', run: (lab, { item }) => record(lab, item.id, false) },
  },
});
