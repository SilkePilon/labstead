import { definePlugin, issue, stat, update } from '@labstead/sdk';
import type { Row } from '../_media/api.ts';
import { collectAppUpdates, collectCounts, collectIssues, readInfo, readStatus } from './collect.ts';

const probe = { path: '/status.php', contains: '"productname":"Nextcloud"' };

export default definePlugin({
  id: 'nextcloud',
  name: 'Nextcloud',
  what: 'Active users, files and warnings',
  about:
    'Shows active users, files, free space, apps with an update and what Nextcloud itself warns about. Never shows names of files.',
  group: 'Files',
  popular: 68,
  logo: 'nextcloud',
  provides: { stat, issue, update },
  finds: [
    {
      images: ['nextcloud', 'ghcr.io/nextcloud/all-in-one', 'ghcr.io/nextcloud-releases/all-in-one'],
      charts: ['nextcloud'],
      port: 80,
      probe,
      unlock: [
        { field: 'user', env: 'NEXTCLOUD_ADMIN_USER' },
        { field: 'password', env: 'NEXTCLOUD_ADMIN_PASSWORD' },
      ],
    },
    { images: ['linuxserver/nextcloud', 'lscr.io/linuxserver/nextcloud'], port: 443, https: true, probe },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://cloud.example.com' },
      token: { type: 'secret', label: 'Monitoring token', optional: true },
      user: { type: 'text', label: 'Admin name', optional: true },
      password: { type: 'secret', label: 'App password', optional: true },
    },
    headers: { 'OCS-APIRequest': 'true', 'NC-Token': '{token}' },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Set up access',
      steps: [
        'Choose a long random token, set it with the command and enter it here',
        'For warnings and background jobs, enter an admin name and app password too',
        'Open *Personal settings*, then *Security* and *Devices & sessions*',
        'Enter an *App name* and select *Create new app password*',
      ],
      access: 'Only numbers with the token, else everything',
      why: 'Nextcloud shows its warnings only to an admin',
      commands: [
        {
          label: 'In a container',
          text: 'docker exec -u www-data nextcloud php occ config:app:set serverinfo token --value yourtoken',
        },
        { label: 'Without a container', text: 'php occ config:app:set serverinfo token --value yourtoken' },
      ],
      open: { label: 'Open security', path: '/settings/user/security' },
      docs: 'https://github.com/nextcloud/serverinfo#api',
    },
    test: async (lab) => {
      const { versionstring, maintenance } = await readStatus(lab);
      if (maintenance) return { version: versionstring, about: 'Maintenance mode' };
      if (lab.config.user) {
        const { ocs } = await lab.get<{ ocs: { data: Row } }>('/ocs/v2.php/cloud/user', { query: { format: 'json' } });
        if (!ocs.data.groups?.includes('admin')) throw new Error(`${lab.config.user} is not an admin of Nextcloud`);
      }
      await readInfo(lab);
      return { version: versionstring };
    },
  },
  collect: {
    issues: { every: '2m', gives: ['issue'], run: async (lab) => ({ issue: await collectIssues(lab) }) },
    counts: { every: '5m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    updates: { every: '12h', gives: ['update'], run: async (lab) => ({ update: await collectAppUpdates(lab) }) },
  },
});
