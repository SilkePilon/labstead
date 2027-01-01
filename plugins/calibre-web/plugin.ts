import { definePlugin, job, stat } from '@labstead/sdk';
import type { Row } from '../_media/api.ts';
import { collectCounts, collectTasks, readVersion } from './collect.ts';
import { signIn } from './signin.ts';

export default definePlugin({
  id: 'calibre-web',
  name: 'Calibre-Web',
  what: 'Books, conversions and uploads',
  about: 'Shows how many books there are and if conversions, uploads and imports run or fail. Never shows titles.',
  group: 'Media',
  popular: 64,
  logo: 'calibre-web',
  provides: { stat, job },
  finds: {
    images: [
      'linuxserver/calibre-web',
      'technosoft2000/calibre-web',
      'crocodilestick/calibre-web-automated',
      'ghcr.io/crocodilestick/calibre-web-automated',
    ],
    charts: ['calibre-web', 'calibre-web-automated'],
    port: 8083,
    probe: { path: '/login', contains: '<title>Calibre-Web' },
  },
  connect: {
    cookies: true,
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8083' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Choose account',
      steps: [
        'Open *Admin* and select *Add New User*',
        'Enter a name and password for this site. No permissions are needed',
        'With *Admin User* the site sees the tasks of everyone, else only its own',
      ],
      access: 'Books, without changing them',
      open: { label: 'Open admin', path: '/admin/view' },
      docs: 'https://github.com/janeczku/calibre-web/wiki',
    },
    session: async (lab) => {
      await signIn(lab);
      return { ttl: '24h' };
    },
    test: async (lab) => {
      const { books } = await lab.get<Row>('/opds/stats');
      if (books === undefined) throw new Error('There is no Calibre-Web at this address');
      return { version: await readVersion(lab) };
    },
  },
  collect: {
    tasks: { every: '1m', gives: ['job'], run: async (lab) => ({ job: await collectTasks(lab) }) },
    counts: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
  },
});
