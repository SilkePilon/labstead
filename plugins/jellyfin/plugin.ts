import { defineServer } from '../_emby/define.ts';

export default defineServer({
  id: 'jellyfin',
  name: 'Jellyfin',
  what: 'Active streams, library and jobs',
  popular: 85,
  about: 'Shows who is watching what and how, the size of every library and what nobody plays, and runs library scans.',
  finds: {
    images: [
      'jellyfin/jellyfin',
      'ghcr.io/jellyfin/jellyfin',
      'lscr.io/linuxserver/jellyfin',
      'linuxserver/jellyfin',
      'ghcr.io/linuxserver/jellyfin',
      'ghcr.io/hotio/jellyfin',
      'hotio/jellyfin',
      'nyanmisaka/jellyfin',
    ],
    charts: ['jellyfin'],
    port: 8096,
    probe: { path: '/System/Info/Public', contains: 'Jellyfin Server' },
  },
  headers: { Authorization: 'MediaBrowser Token="{key}"' },
  guide: {
    get: 'Create API key',
    steps: [
      'Open the menu and choose *Dashboard*',
      'Open *API Keys* under *Advanced*',
      'Select *New API Key*, enter a name and copy the key',
    ],
    access: 'Everything in Jellyfin',
    why: 'Every API key of Jellyfin is an administrator key',
    wide: true,
    open: { label: 'Open API keys', path: '/web/#/dashboard/keys' },
    docs: 'https://jellyfin.org/docs/general/server/configuration/',
  },
  is: ({ ProductName }) => ProductName === 'Jellyfin Server',
  oldest: [10, 9],
  quiet: /^(Clean|Delete|Optimize|Plugin|Move|RefreshInternet|RefreshPeople)/,
  pages: {
    home: '/web/#/home',
    tasks: '/web/#/dashboard/tasks',
    libraries: '/web/#/dashboard/libraries',
    users: '/web/#/dashboard/users',
    item: (id, server) => `/web/#/details?id=${id}&serverId=${server}`,
  },
  message: (Text) => ({ json: { Header: 'Labstead', Text, TimeoutMs: 10_000 } }),
});
