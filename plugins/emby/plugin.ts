import { defineServer } from '../_emby/define.ts';

export default defineServer({
  id: 'emby',
  name: 'Emby',
  what: 'Active streams, library and jobs',
  popular: 44,
  about: 'Shows who is watching what and how, the size of every library and what nobody plays, and runs library scans.',
  finds: {
    images: [
      'emby/embyserver',
      'emby/embyserver_arm64v8',
      'lscr.io/linuxserver/emby',
      'linuxserver/emby',
      'ghcr.io/linuxserver/emby',
      'ghcr.io/hotio/emby',
      'hotio/emby',
    ],
    charts: ['emby'],
    port: 8096,
    probe: { path: '/web/index.html', contains: 'emby' },
  },
  headers: { 'X-Emby-Token': '{key}' },
  guide: {
    get: 'Create API key',
    steps: [
      'Open *Manage Emby Server* with the gear at the top',
      'Open *API Keys* under *Advanced*',
      'Select *New API Key*, enter a name and copy the key',
    ],
    access: 'Everything in Emby',
    why: 'Every API key of Emby is an administrator key',
    wide: true,
    open: { label: 'Open API keys', path: '/web/index.html#!/apikeys' },
    docs: 'https://dev.emby.media/doc/restapi/API-Key-Authentication.html',
  },
  is: ({ ProductName }) => ProductName === undefined,
  oldest: [4, 7],
  quiet: /^(Delete|Clean|PluginUpdates|SystemUpdate|Vacuum|Optimize|RefreshInternet|Hardware|Rotate)/,
  pages: {
    home: '/web/index.html',
    tasks: '/web/index.html#!/scheduledtasks',
    libraries: '/web/index.html#!/librarysetup',
    users: '/web/index.html#!/users',
    item: (id, server) => `/web/index.html#!/item?id=${id}&serverId=${server}`,
  },
  message: (Text) => ({ query: { Header: 'Labstead', Text, TimeoutMs: 10_000 } }),
});
