import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { app, createLab, machine, part } from './lab.ts';

const MINUTE = 60_000;
const folders: string[] = [];
const file = () => {
  const folder = mkdtempSync(join(tmpdir(), 'labstead-items-'));
  folders.push(folder);
  return join(folder, 'test.db');
};
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

describe('ids', () => {
  it('makes short readable ids and keeps them', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a1', { name: 'Home Assistant' }), app('b2', { name: 'Jellyfin' })] });
    lab.give('docker', { app: [app('b2', { name: 'Jellyfin media' }), app('a1', { name: 'Home Assistant' })] });
    expect(lab.ids('app')).toEqual(['home-assistant', 'jellyfin']);
    expect(lab.one('app', 'jellyfin').name).toBe('Jellyfin media');
  });

  it('keeps two different things with the same name apart', () => {
    const lab = createLab();
    lab.give('docker-1', { app: [app('db')], machine: [machine('mini', { machineId: 'aaaa1111' })] });
    lab.give('docker-2', { app: [app('db')], machine: [machine('mini', { machineId: 'bbbb2222' })] });
    expect(lab.ids('app')).toEqual(['db', 'db-2']);
    expect(lab.ids('machine')).toEqual(['mini', 'mini-2']);
  });

  it('keeps ids after a restart, whatever answers first', () => {
    const path = file();
    const first = createLab(path);
    first.give('docker-1', { app: [app('x1', { name: 'db' })] });
    first.give('docker-2', { app: [app('x2', { name: 'db' })] });
    first.items.flush();
    first.core.db.close();
    const second = createLab(path);
    second.connect('docker-1');
    second.give('docker-2', { app: [app('x2', { name: 'db' })] });
    expect(second.ids('app')).toEqual(['db-2']);
    second.give('docker-1', { app: [app('x1', { name: 'db' })] });
    expect(second.one('app', 'db').from).toEqual([{ plugin: 'docker', connection: 'docker-1', id: 'x1' }]);
  });
});

describe('joining', () => {
  it('shows a stream once when a media server and its monitor see it', () => {
    const lab = createLab();
    lab.plugin('monitor', { rank: { stream: -10 } });
    lab.plugin('server', { actions: [{ id: 'stop', on: 'stream' }] });
    const stream = { name: 'Sintel', session: '5beb18ca/12' };
    lab.give('monitor', { stream: [{ ...stream, id: '12', user: 'alex', quality: '1080p' }] });
    lab.give('server', { stream: [{ ...stream, id: 'x9', quality: '4K' }] });
    expect(lab.ids('stream')).toHaveLength(1);
    const [id] = lab.ids('stream');
    expect(lab.one('stream', id!)).toMatchObject({ user: 'alex', quality: '4K' });
    lab.give('monitor', {
      stream: [
        { ...stream, id: '12' },
        { ...stream, id: '13', session: '5beb18ca/13' },
      ],
    });
    expect(lab.ids('stream')).toHaveLength(2);
    lab.give('server', { stream: [] });
    lab.give('monitor', { stream: [] });
    expect(lab.ids('stream')).toEqual([]);
  });

  it('joins a virtual machine, its docker host and its vpn device', () => {
    const lab = createLab();
    lab.plugin('proxmox', { rank: { machine: 10 } });
    lab.give('proxmox', {
      machine: [
        machine('qemu/100', {
          name: 'media',
          type: 'virtual',
          uuid: '4C4C4544-0042-3510',
          macs: ['BC:24:11:AA:BB:01'],
        }),
      ],
    });
    lab.give('docker', {
      machine: [machine('host', { name: 'media-vm', macs: ['bc:24:11:aa:bb:01'], hostnames: ['media-vm'] })],
    });
    lab.give('tailscale', { machine: [machine('n1', { name: 'media-vm', hostnames: ['media-vm.tail1234.ts.net'] })] });
    expect(lab.ids('machine')).toEqual(['media']);
    expect(lab.one('machine', 'media').from.map(({ plugin }) => plugin)).toEqual(['proxmox', 'docker', 'tailscale']);
    expect(lab.one('machine', 'media').type).toBe('virtual');
  });

  it('does not join clones that share a machine id', () => {
    const lab = createLab();
    const shared = 'd41d8cd98f00b204e9800998ecf8427e';
    lab.give('proxmox', {
      machine: [
        machine('100', { name: 'web-a', machineId: shared, uuid: 'aaaa-0001', macs: ['bc:24:11:00:00:01'] }),
        machine('101', { name: 'web-b', machineId: shared, uuid: 'aaaa-0002', macs: ['bc:24:11:00:00:02'] }),
      ],
    });
    lab.give('docker', { machine: [machine('h', { name: 'web-b', machineId: shared, macs: ['bc:24:11:00:00:02'] })] });
    expect(lab.ids('machine')).toEqual(['web-a', 'web-b']);
    expect(lab.one('machine', 'web-b').from).toHaveLength(2);
    expect(lab.one('machine', 'web-a').from).toHaveLength(1);
  });

  it('does not join clones that two docker hosts report one by one', () => {
    const lab = createLab();
    const shared = 'd41d8cd98f00b204e9800998ecf8427e';
    lab.give('docker-1', { machine: [machine('h', { name: 'web-a', hostnames: ['web-a'], machineId: shared })] });
    lab.give('docker-2', { machine: [machine('h', { name: 'web-b', hostnames: ['web-b'], machineId: shared })] });
    expect(lab.ids('machine')).toEqual(['web-a', 'web-b']);
  });

  it('separates a clone that was joined before the truth was known', () => {
    const lab = createLab();
    const shared = 'd41d8cd98f00b204e9800998ecf8427e';
    lab.give('docker', { machine: [machine('h', { name: 'web-a', machineId: shared })] });
    lab.give('agent', { machine: [machine('z', { name: 'web-b', machineId: shared })] });
    expect(lab.ids('machine')).toEqual(['web-a']);
    lab.give('docker', { machine: [machine('h', { name: 'web-a', machineId: shared, macs: ['bc:24:11:00:00:01'] })] });
    lab.give('agent', {
      machine: [machine('z', { name: 'web-b', machineId: shared, uuid: 'x-9999', macs: ['bc:24:11:00:00:02'] })],
    });
    expect(lab.ids('machine')).toEqual(['web-a', 'web-b']);
  });

  it('joins a container machine only with itself, not with its host', () => {
    const lab = createLab();
    lab.give('proxmox', {
      machine: [
        machine('node/pve1', { name: 'pve1', uuid: '1111-2222', macs: ['a8:a1:59:00:00:01'], hostnames: ['pve1'] }),
        machine('lxc/200', { name: 'dns', type: 'container', macs: ['bc:24:11:00:00:20'], hostnames: ['dns'] }),
      ],
    });
    lab.give('docker', {
      machine: [machine('h', { name: 'dns', uuid: '1111-2222', macs: ['bc:24:11:00:00:20'], hostnames: ['dns'] })],
    });
    expect(lab.one('machine', 'dns').from).toHaveLength(2);
    expect(lab.one('machine', 'pve1').from).toHaveLength(1);
  });

  it('keeps a machine together when its address changes, and ignores who has the old address', () => {
    const lab = createLab();
    lab.give('proxmox', {
      machine: [machine('1', { name: 'mini', macs: ['bc:24:11:00:00:01'], ips: ['192.168.1.20'] })],
    });
    lab.give('agent', {
      machine: [machine('m', { name: 'mini', macs: ['bc:24:11:00:00:01'], ips: ['192.168.1.20'] })],
    });
    lab.give('agent', {
      machine: [machine('m', { name: 'mini', macs: ['bc:24:11:00:00:01'], ips: ['192.168.1.77'] })],
    });
    lab.give('tailscale', {
      machine: [machine('t', { name: 'printer', hostnames: ['printer'], ips: ['192.168.1.20'] })],
    });
    expect(lab.one('machine', 'mini').from).toHaveLength(2);
    expect(lab.ids('machine')).toEqual(['mini', 'printer']);
  });

  it('does not trust bridge addresses and usual names', () => {
    const lab = createLab();
    lab.give('docker', { machine: [machine('a', { hostnames: ['raspberrypi'], ips: ['172.17.0.1'] })] });
    lab.give('ssh', { machine: [machine('b', { hostnames: ['raspberrypi'], ips: ['172.17.0.1'] })] });
    expect(lab.ids('machine')).toEqual(['a', 'b']);
    lab.give('docker', { machine: [machine('a', { hostnames: ['raspberrypi'], ips: ['192.168.1.9'] })] });
    lab.give('ssh', { machine: [machine('b', { hostnames: ['raspberrypi'], ips: ['192.168.1.9'] })] });
    expect(lab.ids('machine')).toEqual(['a']);
  });

  it('joins apps by address, not by the name of a container', () => {
    const lab = createLab();
    lab.give('docker-1', { app: [app('jellyfin', { addresses: ['192.168.1.10:8096', 'jellyfin:8096'] })] });
    lab.give('docker-2', { app: [app('jellyfin', { addresses: ['192.168.1.11:8096', 'jellyfin:8096'] })] });
    lab.give('homepage', {
      app: [app('link', { name: 'Movies', origin: 'link', addresses: ['http://192.168.1.11:8096/web'] })],
    });
    expect(lab.ids('app')).toEqual(['jellyfin', 'jellyfin-2']);
    expect(lab.one('app', 'jellyfin-2').from).toHaveLength(2);
  });

  it('follows an address that now belongs to another app', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('jellyfin', { addresses: ['192.168.1.10:8096'] })] });
    lab.give('homepage', { app: [app('link', { name: 'Movies', addresses: ['192.168.1.10:8096'] })] });
    expect(lab.one('app', 'jellyfin').from).toHaveLength(2);
    lab.give('docker', {
      app: [app('jellyfin', { addresses: ['192.168.1.10:9000'] }), app('emby', { addresses: ['192.168.1.10:8096'] })],
    });
    lab.give('homepage', { app: [app('link', { name: 'Movies', addresses: ['http://192.168.1.10:8096'] })] });
    lab.give('homepage', {
      app: [app('link', { name: 'Movies', addresses: ['192.168.1.10:8096', '192.168.1.10:8097'] })],
    });
    expect(lab.one('app', 'emby').from).toHaveLength(2);
    expect(lab.one('app', 'jellyfin').from).toHaveLength(1);
  });

  it('merges two entities when a later source proves they are one, and the old id still works', () => {
    const lab = createLab();
    lab.give('docker', { machine: [machine('h', { name: 'nas', hostnames: ['storage'], machineId: 'abcd1234' })] });
    lab.later(1000);
    lab.give('proxmox', { machine: [machine('9', { name: 'truenas-vm', uuid: 'feed-0001' })] });
    expect(lab.ids('machine')).toEqual(['nas', 'truenas-vm']);
    lab.give('agent', { machine: [machine('q', { name: 'x', uuid: 'feed-0001', machineId: 'abcd1234' })] });
    expect(lab.ids('machine')).toEqual(['nas']);
    expect(lab.one('machine', 'truenas-vm').id).toBe('nas');
    expect(lab.one('machine', 'nas').from).toHaveLength(3);
  });
});

describe('things that come, go and move', () => {
  it('gives a recreated container its old id', () => {
    const lab = createLab();
    lab.give('docker', { part: [part('3f2a', { name: 'jellyfin' }), part('77aa', { name: 'db' })] });
    lab.give('docker', { part: [part('9b1c', { name: 'jellyfin' }), part('77aa', { name: 'db' })] });
    expect(lab.ids('part')).toEqual(['db', 'jellyfin']);
    expect(lab.one('part', 'jellyfin').from[0]!.id).toBe('9b1c');
  });

  it('gives a recreated container its old id after a restart of the site', () => {
    const path = file();
    const first = createLab(path);
    first.give('docker', { part: [part('3f2a', { name: 'jellyfin' })] });
    first.items.rename('part', 'jellyfin', { name: 'Movies' });
    first.items.flush();
    first.core.db.close();
    const second = createLab(path);
    second.give('docker', { part: [part('9b1c', { name: 'jellyfin' })] });
    expect(second.ids('part')).toEqual(['jellyfin']);
    expect(second.one('part', 'jellyfin').name).toBe('Movies');
  });

  it('keeps an app that moves to another machine', () => {
    const lab = createLab();
    lab.give('docker-1', { app: [app('media/jellyfin', { name: 'jellyfin' })] });
    lab.give('docker-1', { app: [] });
    lab.later(5 * MINUTE);
    lab.give('docker-2', { app: [app('stacks/jellyfin', { name: 'jellyfin' })] });
    expect(lab.ids('app')).toEqual(['jellyfin']);
    expect(lab.one('app', 'jellyfin').from).toEqual([
      { plugin: 'docker', connection: 'docker-2', id: 'stacks/jellyfin' },
    ]);
  });

  it('keeps an app that starts on the new machine before it stops on the old one', () => {
    const lab = createLab();
    lab.give('docker-1', { app: [app('jellyfin')] });
    lab.later(MINUTE);
    lab.give('docker-2', { app: [app('jellyfin')] });
    expect(lab.ids('app')).toEqual(['jellyfin', 'jellyfin-2']);
    lab.later(MINUTE);
    lab.give('docker-1', { app: [] });
    expect(lab.ids('app')).toEqual(['jellyfin']);
    expect(lab.one('app', 'jellyfin').from[0]!.connection).toBe('docker-2');
  });

  it('does not mistake an unreachable host for one that lost its apps', () => {
    const path = file();
    const first = createLab(path);
    first.give('docker-1', { app: [app('db')] });
    first.items.flush();
    first.core.db.close();
    const second = createLab(path);
    second.connect('docker-1', { state: 'failed' });
    second.give('docker-2', { app: [app('db')] });
    expect(second.ids('app')).toEqual(['db-2']);
  });

  it('shows a real name before an address when two plugins know a device', () => {
    const lab = createLab();
    const phone = { state: 'online', macs: ['02:00:5e:00:53:01'] };
    lab.give('router', { device: [{ id: 'a', name: '192.0.2.30', ...phone }] });
    lab.give('access', { device: [{ id: 'b', name: '02:00:5E:00:53:01', ...phone }] });
    expect(lab.items.all('device').map(({ name }) => name)).toEqual(['192.0.2.30']);
    lab.give('dns', { device: [{ id: 'c', name: 'alex-phone', ...phone }] });
    expect(lab.items.all('device').map(({ name }) => name)).toEqual(['alex-phone']);
  });

  it('keeps a virtual machine that moves to another node', () => {
    const lab = createLab();
    lab.give('proxmox', { machine: [machine('pve1/qemu/100', { name: 'web', uuid: 'aa-bb-cc-01' })] });
    lab.give('proxmox', { machine: [machine('pve2/qemu/100', { name: 'web-renamed', uuid: 'aa-bb-cc-01' })] });
    expect(lab.ids('machine')).toEqual(['web']);
  });

  it('gives things their id back when a connection is added again', () => {
    const lab = createLab();
    lab.give('docker-1', { app: [app('db', { name: 'db' }), app('media')] });
    lab.items.rename('app', 'media', { name: 'Films' });
    lab.forget('docker-1');
    expect(lab.ids('app')).toEqual([]);
    lab.later(30 * 24 * 60 * MINUTE);
    lab.give('docker-7', { app: [app('db'), app('media')] });
    expect(lab.ids('app')).toEqual(['db', 'media']);
    expect(lab.one('app', 'media').name).toBe('Films');
  });

  it('waits before something is gone, except when nothing is left to doubt', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a'), app('b')] });
    lab.items.flush();
    lab.give('docker', { app: [app('a')] });
    expect(lab.ids('app')).toEqual(['a', 'b']);
    lab.give('docker', { app: [app('a'), app('b')] });
    lab.give('docker', { app: [app('b')] }, { final: true });
    expect(lab.ids('app')).toEqual(['b']);
    lab.items.flush();
    expect(lab.events.at(-1)?.gone).toEqual(['a']);
  });

  it('forgets events at once and does not reuse their ids for other ones', () => {
    const lab = createLab();
    const event = (id: string) => ({ id, name: 'Restart', at: 1_800_000_000_000, type: 'restart' });
    lab.give('docker', { event: [event('1'), event('2')] });
    lab.give('docker', { event: [event('2'), event('3')] });
    expect(lab.ids('event')).toEqual(['restart-2', 'restart-3']);
  });
});

describe('by hand', () => {
  it('joins two things and keeps them together', () => {
    const path = file();
    const lab = createLab(path);
    lab.give('docker', { app: [app('grafana')] });
    lab.give('homepage', { app: [app('stats', { name: 'Stats' })] });
    lab.items.join('app', ['grafana', 'stats']);
    expect(lab.ids('app')).toEqual(['grafana']);
    lab.items.flush();
    lab.core.db.close();
    const again = createLab(path);
    again.give('homepage', { app: [app('stats', { name: 'Stats' })] });
    again.give('docker', { app: [app('grafana')] });
    expect(again.ids('app')).toEqual(['grafana']);
  });

  it('splits what was joined by mistake, and does not join it again', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('a', { addresses: ['192.168.1.2:80'] })] });
    lab.give('homepage', { app: [app('b', { addresses: ['192.168.1.2:80'] })] });
    expect(lab.ids('app')).toEqual(['a']);
    lab.items.split('app', 'a');
    expect(lab.ids('app')).toEqual(['a', 'b']);
    lab.give('homepage', { app: [app('b', { addresses: ['192.168.1.2:80', '192.168.1.2:81'] })] });
    expect(lab.ids('app')).toEqual(['a', 'b']);
  });

  it('keeps own names and hides things', () => {
    const lab = createLab();
    lab.give('docker', { app: [app('sonarr', { logo: 'sonarr' })] });
    lab.items.rename('app', 'sonarr', { name: 'Series', logo: 'tv', hidden: true });
    expect(lab.one('app', 'sonarr')).toMatchObject({ name: 'Series', logo: 'tv' });
    lab.items.rename('app', 'sonarr', { name: null, logo: null });
    expect(lab.one('app', 'sonarr')).toMatchObject({ name: 'sonarr', logo: 'sonarr' });
  });
});

describe('addresses', () => {
  const route = (id: string, more: object) => ({
    ...{ id, name: id, state: 'running', host: 'photos.example.com', reach: 'local' },
    ...more,
  });
  const setup = () => {
    const lab = createLab();
    lab.plugin('traefik', { rank: { route: 20 } });
    lab.plugin('cloudflare', {});
    return lab;
  };

  it('joins one address of a tunnel and a proxy, and keeps the wider exposure and the stronger sign-in', () => {
    const lab = setup();
    lab.give('cloudflare', {
      route: [route('photos.example.com', { reach: 'public', protection: 'none', target: 'http://traefik:80' })],
    });
    lab.give('traefik', {
      route: [route('photos.example.com', { protection: 'password', target: 'http://photos:2283', path: '/' })],
    });
    expect(lab.ids('route')).toHaveLength(1);
    expect(lab.one('route', lab.ids('route')[0]!)).toMatchObject({
      reach: 'public',
      protection: 'password',
      target: 'http://photos:2283',
    });
  });

  it('keeps other paths and names apart', () => {
    const lab = setup();
    lab.give('cloudflare', { route: [route('photos.example.com', { reach: 'public' })] });
    lab.give('traefik', {
      route: [
        route('photos.example.com/api', { path: '/api' }),
        route('wiki.example.com', { host: 'wiki.example.com' }),
      ],
    });
    expect(lab.ids('route')).toHaveLength(3);
  });

  it('joins the app of a plugin with the app its connection belongs to', () => {
    const lab = createLab();
    const running = (id: string, name: string) => ({ id, name, state: 'running' });
    lab.plugin('grafana', { name: 'Grafana' });
    lab.plugin('kubernetes', { rank: { app: 60 } });
    lab.give('grafana', { app: [running('grafana', 'Grafana')] });
    lab.give('kubernetes', { app: [running('monitoring', 'Monitoring')] });
    expect(lab.ids('app')).toEqual(['grafana', 'monitoring']);
    lab.connect('grafana', { app: 'monitoring' });
    lab.give('grafana', { app: [running('grafana', 'Grafana'), running('other', 'Other')] });
    expect(lab.ids('app')).toEqual(['monitoring', 'other']);
    expect(lab.one('app', 'monitoring').name).toBe('Monitoring');
  });
});
