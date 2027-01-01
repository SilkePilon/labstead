import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Platform } from '@labstead/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type App, matchApp, type Part } from '../../src/discovery/apps/rules.ts';
import { type Home, numbersOf, partsOf } from '../../src/discovery/platforms/facts.ts';
import { helpFor } from '../../src/discovery/platforms/help.ts';
import { createPlatforms } from '../../src/discovery/platforms/index.ts';
import { bestOf, fillPath, lookAt } from '../../src/discovery/platforms/sockets.ts';
import { around, door, engine, films, rulesOf, shield, testHome } from './home.ts';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
let folder = '';
let server: Server | undefined;
const listen = (path: string) => new Promise<void>((done) => (server = createServer().listen(path, done)));
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sockets-'));
});
afterEach(() => {
  server?.close();
  server = undefined;
  rmSync(folder, { recursive: true, force: true });
});
const nobody: Home = { machines: [], apps: [], parts: [], matches: [], labelOf: () => undefined };

describe('Sockets', () => {
  it('tells why a socket cannot be used', async () => {
    const path = join(folder, 'engine.sock');
    expect(await lookAt(path, around())).toEqual({ path, state: 'missing' });
    await listen(path);
    expect(await lookAt(path, around())).toMatchObject({ state: 'answers' });
    if (process.getuid?.() === 0) return;
    chmodSync(path, 0o000);
    const group = process.getgid!();
    expect(await lookAt(path, around({ groups: [] }))).toEqual({ path, state: 'denied', group });
    expect(await lookAt(path, around({ groups: [group], guarded: true }))).toMatchObject({ state: 'selinux' });
    expect(await lookAt(path, around({ mapped: true }))).toMatchObject({ state: 'userns' });
  });
  it('picks the most useful answer of several paths', () => {
    expect(
      bestOf([
        { path: 'a', state: 'missing' },
        { path: 'b', state: 'denied', group: 998 },
      ])?.path,
    ).toBe('b');
  });
  it('fills in variables and leaves out what has none', () => {
    expect(fillPath('$XDG_RUNTIME_DIR/engine.sock', { XDG_RUNTIME_DIR: '/run/user/1000' })).toBe(
      '/run/user/1000/engine.sock',
    );
    expect(fillPath('${NOTHING}/engine.sock', {})).toBeUndefined();
    expect(fillPath('unix:///run/engine.sock', {})).toBe('/run/engine.sock');
  });
});

describe('Help', () => {
  const info = rulesOf(engine)[0]!.plugin.platform;
  it('comes from the plugin, with the real group and path', () => {
    expect(helpFor('denied', info, { group: 998, socket: '/var/run/engine.sock' })).toEqual({
      reason: 'denied',
      text: 'Group 998 may use the socket',
      steps: [{ text: 'Add the group', copy: 'group_add: ["998"]' }],
    });
  });
  it('says something useful when the plugin does not', () => {
    expect(helpFor('closed', undefined, { socket: '/x.sock' })).toEqual({
      reason: 'closed',
      text: '/x.sock does not answer',
      steps: [],
    });
  });
});

describe('Platforms', () => {
  const platformsWith = (path: string) => {
    const own = { ...engine, finds: { sockets: [path] } };
    const home = testHome(own, films);
    const platforms = createPlatforms({
      ...{ core: home.core, log: quiet, around: around(), changed() {} },
      rules: () => rulesOf(own, films),
    });
    return { home, platforms };
  };
  it('turns on the plugin whose socket answers', async () => {
    const path = join(folder, 'engine.sock');
    await listen(path);
    const { home, platforms } = platformsWith(path);
    await platforms.check();
    expect(home.on.has('engine')).toBe(true);
    home.core.put('platform', [
      {
        id: 'mini',
        name: 'Engine on mini',
        version: '29.1',
        type: 'containers',
        from: [{ plugin: 'engine', connection: 'engine-1', id: 'x' }],
      },
    ]);
    const { platforms: list, main } = platforms.read(nobody, new Map());
    expect(main).toBe('engine');
    expect(list).toEqual([
      expect.objectContaining({ id: 'engine', name: 'Engine on mini', state: 'found', version: '29.1' }),
    ]);
  });
  it('leaves everything off and explains what to add when the socket is not there', async () => {
    const path = join(folder, 'gone.sock');
    const { home, platforms } = platformsWith(path);
    await platforms.check();
    expect(home.on.size).toBe(0);
    const [found] = platforms.read(nobody, new Map()).platforms;
    expect(found).toMatchObject({
      state: 'missing',
      missing: { reason: 'missing', steps: [{ copy: `- ${path}:${path}` }] },
    });
  });
});

describe('Facts', () => {
  const base = { from: [], seen: 1, platform: 'p' };
  const apps = [
    { ...base, id: 'proxy', name: 'proxy', kind: 'app', state: 'running', version: '3.7', image: 'door' },
    { ...base, id: 'dns', name: 'dns', kind: 'app', state: 'running', image: 'shield' },
  ] as unknown as App[];
  const home: Home = {
    machines: [
      { ...base, id: 'mini', name: 'mini', kind: 'machine', memorySize: 32e9, os: 'Debian', osVersion: '13' },
      { ...base, id: 'vm', name: 'vm', kind: 'machine', memorySize: 8e9, host: 'mini' },
    ],
    apps,
    parts: [
      { ...base, id: 'a', name: 'a', kind: 'part', type: 'container' } as Part,
      { ...base, id: 'b', name: 'b', kind: 'part', type: 'container' } as Part,
    ],
    matches: apps.flatMap((app) => matchApp(app, [], rulesOf(door, shield))),
    labelOf: () => 'Container',
  };
  const platform = { id: 'p', name: 'P', kind: 'platform', from: [], seen: 1, type: 'containers' };
  it('counts from the items', () => {
    expect(numbersOf(platform, { ...home, machines: home.machines.slice(0, 1) })).toEqual([
      { label: 'machine', value: 1 },
      { label: 'containers', value: 2 },
      { label: 'memory', value: 32e9, unit: 'bytes' },
    ]);
    expect(numbersOf(platform, home)).toContainEqual({ label: 'guests', value: 1 });
  });
  it('shows what belongs to it by what a plugin does', () => {
    const other = { id: 'o', name: 'Other', logo: 'other' } as Platform;
    expect(partsOf(platform, [other], home)).toEqual([
      { role: 'Platform', name: 'Other', logo: 'other' },
      { role: 'Reverse proxy', name: 'Door', version: '3.7' },
      { role: 'Ad blocking', name: 'Shield' },
      { role: 'Operating system', name: 'Debian', version: '13' },
    ]);
  });
});
