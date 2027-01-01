import { app, count, definePlugin, machine, part, platform } from '@labstead/sdk';

const labels = {
  'homepage.name': 'Cinema',
  'homepage.group': 'Media',
  'homepage.href': 'https://films.home.example',
};

export default definePlugin({
  id: 'box',
  name: 'Box',
  what: 'Containers of the test',
  about: 'Gives the test two containers.',
  group: 'Cluster',
  icon: 'package',
  provides: { platform, machine, app, part },
  settings: {
    films: count({ default: 1 }),
    shield: count({ default: 1 }),
    late: count({ default: 0 }),
    open: count({ default: 0 }),
  },
  collect: {
    all: {
      every: '5s',
      run: async (lab) => {
        const ports: Record<string, number> = {
          films: lab.settings.films,
          shield: lab.settings.shield,
          late: lab.settings.late,
          open: lab.settings.open,
        };
        const names = lab.settings.late ? ['films', 'shield', 'late', 'open', 'store'] : ['films', 'shield'];
        const runs = [...names, ...(lab.settings.late ? ['helper'] : [])];
        const images: Record<string, string> = { late: 'films', helper: 'films', open: 'shield' };
        const imageOf = (id: string) => `${images[id] ?? id}/server:1`;
        return {
          platform: [{ id: 'box', name: 'Box', state: 'online' as const, type: 'containers' as const }],
          machine: [
            {
              id: 'here',
              name: 'here',
              state: 'online' as const,
              type: 'physical' as const,
              platform: 'box',
              ips: ['127.0.0.1'],
            },
          ],
          app: names.map((id) => ({
            ...{ id, name: id, state: 'running' as const, machines: ['here'], platform: 'box' },
            image: imageOf(id),
          })),
          part: runs.map((id) => ({
            ...{
              id,
              name: id,
              app: id === 'helper' ? 'store' : id,
              machine: 'here',
              platform: 'box',
              state: 'running' as const,
              type: 'container' as const,
            },
            image: imageOf(id),
            ports: ports[id] ? [{ inside: 8096, outside: ports[id], protocol: 'tcp' as const }] : [],
          })),
        } as never;
      },
    },
  },
  files: {
    on: ['part'],
    read: async (_lab, { item, path }) =>
      new TextEncoder().encode(path === '/config/films.json' && item.id === 'films' ? '{"key": "right-key"}' : ''),
  },
  inspect: {
    on: ['part'],
    read: async (_lab, { item }) => (item.id === 'films' ? { labels } : {}),
  },
});
