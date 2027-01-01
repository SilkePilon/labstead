import { expect, it } from 'vitest';
import type { App, Part } from '../../src/discovery/apps/rules.ts';
import { placesOf } from '../../src/icons/places.ts';
import { around } from '../discovery/home.ts';

const scene = { around: around({ container: false }), machines: [], routes: [] as never[] };
const give = (more: Partial<App>, parts: Partial<Part>[] = [], routes: object[] = []) =>
  placesOf({ kind: 'app', id: 'shop', name: 'Shop', from: [], seen: 1, ...more } as App, parts as Part[], {
    ...scene,
    routes: routes as never[],
  });
const hrefs = (...args: Parameters<typeof give>) => give(...args).list.map(({ url }) => url.href);

it('starts with what a browser uses', () => {
  const machines = [{ id: 'mini', ips: ['192.168.1.5'] }] as never[];
  const part = { name: 'shop-1', machine: 'mini', ports: [{ inside: 3000, outside: 8123 }] } as Part;
  const app = { kind: 'app', id: 'shop', from: [], link: 'http://192.168.1.5:9000/a', machines: ['mini'] } as never;
  const routes = [{ app: 'shop', host: 'shop.example.com', encrypted: true }] as never[];
  expect(placesOf(app, [part], { ...scene, machines, routes }).list.map(({ url }) => url.href)).toEqual([
    'https://shop.example.com/',
    'http://192.168.1.5:9000/a',
    'http://192.168.1.5:8123/',
    'https://192.168.1.5:8123/',
  ]);
});
it('asks the usual web ports of a large app first', () => {
  const addresses = [
    'shop-metrics.web.svc:8082',
    'shop-dex.web.svc:5556',
    'shop-redis.web.svc:6379',
    'shop.web.svc:80',
  ];
  const { list } = give({ addresses });
  expect(list[0]).toMatchObject({ tunnel: true, url: new URL('http://shop.web.svc') });
  expect(list.some(({ url }) => url.port === '6379')).toBe(false);
  expect(list.at(-1)?.url.hostname).toBe('shop-metrics.web.svc');
});
it('keeps to the folder of a route', () => {
  const { list } = give({}, [], [{ app: 'shop', host: 'example.com', path: '/shop', encrypted: true }]);
  expect(list.map(({ url, folder }) => [url.href, folder.href])).toEqual([
    ['https://example.com/shop/', 'https://example.com/shop/'],
  ]);
  expect(hrefs({}, [], [{ app: 'shop', host: '*.example.com' }])).toEqual([]);
});
it('knows which addresses belong to the app', () => {
  const { own } = give({ link: 'http://192.168.1.5:9000' }, [], [{ app: 'shop', host: 'shop.example.com' }]);
  const all = [
    'https://shop.example.com:8443/',
    'http://192.168.1.5:9000/b',
    'http://192.168.1.5:9001/',
    'https://auth.example.com/',
  ];
  expect(all.map((text) => own(new URL(text)))).toEqual([true, true, false, false]);
});
