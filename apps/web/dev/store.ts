import type { StoreApp, StoreField, Task } from '@labstead/protocol';

const rows: [id: string, name: string, logo: string, group: string, what: string, memory: number][] = [
  ['audiobookshelf', 'Audiobookshelf', 'audiobookshelf', 'Media', 'Audiobooks and podcasts', 180],
  ['bookstack', 'BookStack', 'bookstack', 'Documents', 'Wiki with books and chapters', 220],
  ['excalidraw', 'Excalidraw', 'excalidraw', 'Documents', 'Whiteboard for sketches', 60],
  ['forgejo', 'Forgejo', 'forgejo', 'Code', 'Git server with builds', 240],
  ['frigate', 'Frigate', 'frigate', 'Home', 'Recorder for cameras', 1400],
  ['grafana', 'Grafana', 'grafana', 'Monitoring', 'Dashboards and alerts', 260],
  ['immich', 'Immich', 'immich', 'Media', 'Photos and videos from every phone', 2200],
  ['jellyfin', 'Jellyfin', 'jellyfin', 'Media', 'Movies, series and music', 900],
  ['karakeep', 'Karakeep', 'karakeep', 'Documents', 'Bookmarks that search themselves', 420],
  ['n8n', 'n8n', 'n8n', 'Code', 'Automations between apps', 360],
  ['umami', 'Umami', 'umami', 'Monitoring', 'Visitors of a website', 200],
  ['uptime-kuma', 'Uptime Kuma', 'uptime-kuma', 'Monitoring', 'Checks if services answer', 160],
  ['vaultwarden', 'Vaultwarden', 'vaultwarden', 'Security', 'Passwords for the whole family', 60],
];
const GOES: StoreField[] = [
  { id: 'name', label: 'Name', type: 'text', optional: false },
  { id: 'port', label: 'Port', type: 'port', default: '8080', optional: false, note: 'Port on the machine' },
  { id: 'folder', label: 'Data folder', type: 'folder', default: '/srv/data', optional: false },
  { id: 'password', label: 'Admin password', type: 'secret', optional: true, note: 'Empty makes a new one' },
  {
    id: 'size',
    label: 'Size',
    type: 'choice',
    choices: ['small', 'normal', 'large'],
    default: 'normal',
    optional: false,
  },
  { id: 'public', label: 'Public address', type: 'flag', default: 'false', optional: false },
];
export function createStore(tools: {
  has: (id: string) => boolean;
  targets: () => { id: string; name: string }[];
  plugin: string;
  install: (app: StoreApp) => Task;
}) {
  const list = (): StoreApp[] =>
    rows.map(([id, name, logo, group, what, memory]) => ({
      id,
      name,
      logo,
      group,
      what,
      memory,
      link: `https://${id}.example.com`,
      arch: ['amd64', 'arm64'],
      ...(tools.has(id) && { installed: id }),
    }));
  const find = (id: string) => list().find((app) => app.id === id)!;
  return {
    'store.apps': list,
    'store.app': ({ id }: { id: string }) => ({
      app: find(id),
      fields: GOES.map((field) => (field.id === 'name' ? { ...field, default: id } : field)),
      targets: tools.targets().map((target) => ({ ...target, plugin: tools.plugin })),
    }),
    'store.plan': ({ id, values }: { id: string; values: Record<string, string> }) => ({
      files: [
        {
          path: `/srv/stacks/${values.name}/compose.yaml`,
          before: '',
          after: `services:\n  ${values.name}:\n    image: ghcr.io/example/${id}:latest\n    restart: unless-stopped\n    ports:\n      - "${values.port}:80"\n    volumes:\n      - ${values.folder}/${id}:/data\n    environment:\n      SIZE: ${values.size}\n`,
        },
        { path: `/srv/stacks/${values.name}/.env`, before: '', after: 'ADMIN_PASSWORD=••••••••\n' },
      ],
      warnings: values.public === 'true' ? ['The app will be reachable from the internet'] : [],
    }),
    'store.install': ({ id }: { id: string }) => tools.install(find(id)),
  };
}
