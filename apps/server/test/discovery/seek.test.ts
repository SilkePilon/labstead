import type { Connection } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import { domainsOf } from '../../src/discovery/around.ts';
import type { Search } from '../../src/discovery/network/search.ts';
import { findDomains, findNames, labelsOf, type Names } from '../../src/discovery/seek/domains.ts';
import { createSeeker } from '../../src/discovery/seek/index.ts';
import { type Home, readHosts, spotsOf } from '../../src/discovery/seek/spots.ts';
import { around, films, rulesOf } from './home.ts';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const names = (found: Record<string, string> = {}, back: Record<string, string> = {}): Names => ({
  find: async (name) => (found[name] ? [found[name]] : []),
  reverse: async (ip) => (back[ip] ? [back[ip]] : []),
  hear: async (wanted) => new Map(wanted.flatMap((name) => (found[name] ? [[name, found[name]] as const] : []))),
});
const machine = (id: string, ...ips: string[]) =>
  ({ id, kind: 'machine', name: id, from: [], seen: 1, ips }) as unknown as Home['machines'][number];
const link = (plugin: string, address: string) => ({ plugin, fields: { address } }) as unknown as Connection;
const entries = new Map(rulesOf(films).map(({ entry }) => [entry.id, entry]));
const home = (more: Partial<Home> = {}): Home => ({
  ...{ around: around(), machines: [], routes: [], connections: [], url: null, entryOf: (id) => entries.get(id) },
  ...more,
});

describe('Places to look', () => {
  it('starts with known machines, then the machine of the site', () => {
    const { hosts } = readHosts(home({ machines: [machine('mini', '192.168.1.20', '172.17.0.1', '10.42.0.1')] }));
    expect(hosts).toEqual(['192.168.1.20', '172.18.0.1', 'host.docker.internal']);
    const own = around({ container: false, nets: [{ address: '192.168.1.5', cidr: '', mac: '' }] });
    expect(readHosts(home({ around: own })).hosts).toEqual(['192.168.1.5', '127.0.0.1']);
  });
  it('looks where other connections go, and at the names beside them', () => {
    const connections = [link('films', 'https://films.example.com'), link('films', 'http://192.168.1.30:8096')];
    const found = readHosts(home({ connections }));
    expect(found.hosts.slice(0, 2)).toEqual(['films.example.com', '192.168.1.30']);
    expect(found.domains).toEqual(['example.com']);
  });
  it('never makes up names beside a public service', () => {
    const connections = [link('films', 'https://films.com'), link('films', 'https://api.films.example')];
    expect(readHosts(home({ connections })).domains).toEqual([]);
  });
  it('uses the domains of the home', async () => {
    expect(domainsOf('nameserver 192.168.1.1\nsearch lan Home.Example.com\n')).toEqual(['lan', 'home.example.com']);
    const routes = [{ host: 'photos.example.net' }] as unknown as Home['routes'];
    expect(readHosts(home({ routes, url: 'https://site.example.org' })).domains).toEqual([
      'example.org',
      'example.net',
    ]);
    const back = names({}, { '192.168.1.20': 'mini.fritz.box.', '192.168.1.21': 'nas.local' });
    expect(await findDomains(['192.168.1.20', '192.168.1.21'], ['svc.cluster.local', 'lan'], back)).toEqual([
      'lan',
      'fritz.box',
    ]);
  });
  it('only takes names that lead to an address at home', async () => {
    expect(labelsOf('home-assistant', [{ names: ['homeassistant.local'] }])).toEqual([
      'homeassistant.local',
      'home-assistant',
      'homeassistant',
    ]);
    const found = await findNames(
      ['films'],
      ['lan', 'example.com'],
      names({ 'films.lan': '192.168.1.20', 'films.example.com': '203.0.113.9', 'films.local': '192.168.1.21' }),
    );
    expect([...found]).toEqual([
      ['films.lan', '192.168.1.20'],
      ['films.local', '192.168.1.21'],
    ]);
  });
  it('tries the web ports of a name, but not those of every machine', () => {
    const [find] = rulesOf(films)[0]!.finds;
    const spots = spotsOf(find!, { hosts: ['192.168.1.20'], ips: [], domains: [] }, new Map([['films.lan', '']]), true);
    expect(spots.map(({ host, port }) => `${host}:${port}`)).toEqual([
      'films.lan:443',
      'films.lan:80',
      'films.lan:8096',
      '192.168.1.20:8096',
    ]);
  });
});

describe('Seeking', () => {
  const setup = (open: string[], near: Partial<Home> = {}) => {
    const knocks: string[] = [];
    const found: string[] = [];
    const searches: Search[] = [];
    const seeker = createSeeker({
      ...{ log: quiet, rules: () => rulesOf(films), home: () => home(near), isOpen: () => true },
      isSearching: () => false,
      names: names({ 'films.lan': '192.168.1.20' }),
      found: async ({ host, address }) => void found.push(`${host} ${address}`),
      async knock(host, port) {
        knocks.push(`${host}:${port}`);
        return open.includes(`${host}:${port}`) ? 'open' : 'closed';
      },
      reach: async ([spot]) => ({ address: `http://${spot!.host}:${spot!.port}`, spot: spot! }),
      search: async (search) => void searches.push(search),
    });
    return { seeker, knocks, found, searches };
  };
  const machines = [machine('mini', '192.168.1.20')];

  it('finds an app on a known machine and leaves the network alone', async () => {
    const { seeker, found, searches } = setup(['192.168.1.20:8096'], { machines });
    await seeker.seek(['films'], true);
    expect(found).toEqual(['192.168.1.20 http://192.168.1.20:8096']);
    expect(searches).toHaveLength(0);
  });
  it('prefers a name, and keeps the address behind it', async () => {
    const { seeker, found } = setup(['192.168.1.20:8096', 'films.lan:8096'], {
      machines,
      around: around({ domains: ['lan'] }),
    });
    await seeker.seek(['films'], false);
    expect(found).toEqual(['192.168.1.20 http://films.lan:8096']);
  });
  it('searches the network only when asked, and only for what is missing', async () => {
    const { seeker, searches } = setup([], { machines });
    await seeker.seek(['films'], false);
    expect(searches).toHaveLength(0);
    await seeker.seek(['films', 'unknown'], true);
    expect(searches).toHaveLength(1);
    expect(searches[0]!.rules.map(({ entry }) => entry.id)).toEqual(['films']);
    expect(searches[0]!.nets).toEqual(['192.168.1']);
    await seeker.seek(['films'], true);
    expect(searches).toHaveLength(1);
  });
  it('does not knock again and again, until there is a new place to look', async () => {
    const near: Partial<Home> = { machines };
    const { seeker, knocks } = setup([], near);
    await seeker.seek(['films'], false);
    const first = knocks.length;
    await seeker.seek(['films'], false);
    expect(knocks).toHaveLength(first);
    near.machines = [...machines, machine('nas', '192.168.1.30')];
    await seeker.seek(['films'], false);
    expect(knocks).toContain('192.168.1.30:8096');
  });
});
