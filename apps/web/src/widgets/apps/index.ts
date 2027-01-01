import { later, sizes, view, type Widget } from '../kit';

export const apps: Widget[] = [
  {
    id: 'apps',
    name: 'Apps',
    what: 'All apps with their status',
    icon: 'apps',
    group: 'Apps',
    sizes: sizes.ML,
    reads: ['app'],
    Face: later(() => import('./apps')),
    view: view('apps'),
  },
  {
    id: 'app',
    name: 'App',
    what: 'Key metric of one app',
    icon: 'package',
    group: 'Apps',
    sizes: sizes.SM,
    shelf: '1x1',
    pick: { kind: 'app' },
    reads: ['app'],
    Face: later(() => import('./app')),
    view: (id) => (id ? { name: 'app', id } : { name: 'apps' }),
  },
];
