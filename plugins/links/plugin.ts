import { app, definePlugin, link, reachOf, route, rows, text } from '@labstead/sdk';

interface Row {
  name: string;
  address: string;
  logo?: string;
  about?: string;
  app?: string;
}
const idOf = (address: string) =>
  address
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const placeOf = (address: string) => {
  const host = address.replace(/^https?:\/\//, '').split(/[/?#]/)[0]!;
  return { host, reach: reachOf({ host }) };
};

export const readRows = (list: Row[]) => ({
  app: list
    .filter((row) => !row.app)
    .map(({ name, address, logo, about }) => ({
      ...{ id: idOf(address), name, link: address, state: 'running' as const, origin: 'link' as const },
      ...(logo ? { logo } : {}),
      ...(about ? { about } : {}),
    })),
  route: list
    .filter((row) => row.app)
    .map(({ name, address, app: target }) => ({
      ...{ id: idOf(address), name, link: address, app: target!, state: 'running' as const },
      ...placeOf(address),
      encrypted: address.startsWith('https:'),
    })),
});

export default definePlugin({
  id: 'links',
  name: 'Links',
  what: 'Apps that are only known by their address',
  about: 'Shows apps and sites without their own plugin, and extra addresses of apps that are already here.',
  group: 'Other',
  icon: 'globe',
  provides: { app, route },
  settings: {
    list: rows(
      {
        name: text({ example: 'Router' }),
        address: link({ example: 'http://192.0.2.1' }),
        logo: text({ optional: true, example: 'openwrt' }),
        about: text({ optional: true, label: 'Description' }),
        app: text({ optional: true, hidden: true, what: 'Id of the app this address leads to' }),
      },
      { optional: true, label: 'Links' },
    ),
  },
  collect: {
    list: { every: '1h', gives: ['app', 'route'], run: async (lab) => readRows((lab.settings.list ?? []) as Row[]) },
  },
});
