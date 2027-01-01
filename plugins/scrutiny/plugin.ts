import { definePlugin, disk } from '@labstead/sdk';
import { collectDisks, readSummary } from './src/disks.ts';

const images = ['analogj/scrutiny', 'starosdev/scrutiny', 'linuxserver/scrutiny'];

export default definePlugin({
  id: 'scrutiny',
  name: 'Scrutiny',
  what: 'Health and temperature of disks',
  about: 'Shows the disks Scrutiny watches with their health, temperature, age and what is wrong with them.',
  group: 'Storage',
  popular: 72,
  logo: 'scrutiny',
  provides: { disk },
  sees: [disk],
  rank: { disk: 10 },
  finds: [
    {
      images,
      charts: ['scrutiny'],
      port: 8080,
      probe: { path: '/web/', contains: '<title>scrutiny</title>' },
      unlock: [
        { field: 'token', env: 'SCRUTINY_WEB_AUTH_TOKEN' },
        { field: 'token', file: '/opt/scrutiny/config/.auth-token' },
      ],
    },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      token: { type: 'secret', label: 'API token', optional: true },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Leave it empty when Scrutiny opens without a login',
        'Otherwise open *Settings*, then *API tokens*',
        'Create a token with the scope *read* and copy it',
      ],
      access: 'Read only',
      open: { label: 'Open API tokens', path: '/web/api-tokens' },
      docs: 'https://github.com/Starosdev/scrutiny/blob/master/docs/AUTH.md',
    },
    test: async (lab) => {
      const count = Object.keys(await readSummary(lab)).length;
      const told = await lab.get<{ version?: string } | string>('/api/version', { ok: [404] });
      const version = typeof told === 'object' ? told?.version : undefined;
      return { about: `${count} ${count === 1 ? 'disk' : 'disks'}`, ...(version && { version }) };
    },
  },
  collect: { disks: { every: '5m', run: collectDisks } },
});
