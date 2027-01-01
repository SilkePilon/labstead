import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Handlers, Module } from '../../src/core.ts';
import { createLogos } from '../../src/http/logos.ts';
import { createIcons } from '../../src/icons/index.ts';
import { spellingOf } from '../../src/icons/spelling.ts';
import { around } from '../discovery/home.ts';
import { app, createLab, part } from '../items/lab.ts';
import { png, svg } from './draw.ts';
import { page, startWeb, to, type Web } from './web.ts';

const DAY = 86_400_000;
const until = async (fits: () => boolean, what = 'the wanted state') => {
  const late = Date.now() + 1500;
  while (!fits()) {
    if (Date.now() > late) throw new Error(`Waited too long for ${what}`);
    await new Promise((done) => setTimeout(done, 5));
  }
};

describe('icons of apps', () => {
  let web: Web;
  let folder: string;
  let lab: ReturnType<typeof createLab>;
  let icons: Module;
  const who = { me: { id: 'alex', name: 'Alex', kind: 'user' }, site: '' } as never;

  beforeAll(async () => {
    web = await startWeb();
  });
  afterAll(() => web.close());
  beforeEach(() => {
    for (const host of Object.keys(web.sites)) delete web.sites[host];
    web.asked.length = 0;
    folder = mkdtempSync(join(tmpdir(), 'labstead-icons-'));
    mkdirSync(join(folder, 'site/logos'), { recursive: true });
    writeFileSync(join(folder, 'site/logos/jellyfin.svg'), svg());
    begin();
  });
  afterEach(async () => {
    await icons.stop?.(lab.core);
    rmSync(folder, { recursive: true, force: true });
  });
  const begin = () => {
    lab = createLab(join(folder, 'labstead.db'));
    const { core } = lab;
    Object.assign(core.config, { data: folder, site: join(folder, 'site'), logos: false });
    core.audit = { add() {}, read: () => [] };
    core.logos = createLogos(core);
    icons = createIcons(core, {
      ...{ now: () => lab.clock.now, around: around({ container: false }), soon: 5, settles: 1000, wait: 400 },
      find: async () => '127.0.0.1',
    });
  };
  const start = () => icons.start?.(lab.core);
  const host = (name: string) => `${name}.example.com`;
  const link = (name: string) => web.address(host(name));
  const site = (name: string, icon: Buffer | string, head = '') => {
    web.sites[host(name)] = { '/': page(`<link rel="icon" href="/i">${head}`), '/i': icon };
  };
  const mini = { id: 'mini', name: 'mini', state: 'online', ips: ['172.18.0.9'] };
  const opened = (id: string) =>
    part(`${id}-1`, {
      ...{ app: id, machine: 'mini', image: `registry.example.com/${id}` },
      ports: [{ inside: 3000, outside: web.port, protocol: 'tcp' }],
    });
  const logoOf = (id: string) => lab.one('app', id)?.logo as string | undefined;
  const isFound = (id: string) => /^site-[0-9a-f]{16}$/.test(logoOf(id) ?? '');
  const kept = () => readdirSync(join(folder, 'logos')).sort();
  const visits = (name: string) => web.asked.filter((one) => one === `GET ${host(name)}/`).length;
  const rename = (id: string, logo: string | null) =>
    (lab.core.handlers as Handlers)['items.name']!({ kind: 'app', id, logo }, who, AbortSignal.timeout(1000));
  const ask = (id: string) =>
    (lab.core.handlers as Handlers)['items.icon']!({ kind: 'app', id }, who, AbortSignal.timeout(5000));

  it('gives an icon to apps without a logo that exists', async () => {
    for (const name of ['photos', 'notes', 'films']) site(name, png(128, 128, [name.length * 20, 90, 200]));
    lab.give('docker', {
      app: [
        app('photos', { link: link('photos') }),
        app('notes', { link: link('notes'), logo: 'notes' }),
        app('films', { link: link('films'), logo: 'jellyfin' }),
      ],
    });
    start();
    await until(() => isFound('photos') && isFound('notes'));
    expect(logoOf('films')).toBe('jellyfin');
    expect(visits('films')).toBe(0);
    expect(kept()).toHaveLength(2);
    const answer = await lab.core.logos.answer(logoOf('notes')!, async () => true);
    expect(answer.headers.get('content-type')).toBe('image/png');
    expect(answer.headers.get('content-security-policy')).toContain('sandbox');
    await expect(lab.core.logos.answer(logoOf('notes')!, async () => false)).rejects.toThrow('does not exist');
  });

  it('lets the choice of a person win, and offers the icon of the website', async () => {
    for (const name of ['films', 'photos']) site(name, png(name.length * 16));
    lab.give('docker', {
      app: [app('films', { link: link('films'), logo: 'jellyfin' }), app('photos', { link: link('photos') })],
    });
    start();
    await until(() => isFound('photos'));
    await rename('photos', 'jellyfin');
    expect(logoOf('photos')).toBe('jellyfin');
    await rename('photos', null);
    expect(isFound('photos')).toBe(true);
    const { logo } = (await ask('films')) as { logo: string };
    expect(logo).toMatch(/^site-/);
    expect(logoOf('films')).toBe('jellyfin');
    await rename('films', 'website-icon');
    expect(logoOf('films')).toBe(logo);
    await rename('films', null);
    expect(logoOf('films')).toBe('jellyfin');
  });

  it('looks again every two weeks, after a new version, and daily after a failure', async () => {
    site('photos', png(128));
    let count = 0;
    const give = (version = '1.0') =>
      lab.give('docker', {
        app: [
          app('photos', { link: link('photos'), version, restarts: ++count }),
          app('broken', { link: link('broken') }),
        ],
      });
    give();
    start();
    await until(() => isFound('photos') && web.asked.includes(`GET ${host('broken')}/`));
    const first = logoOf('photos');
    await new Promise((done) => setTimeout(done, 60));
    const [photos, broken] = [visits('photos'), visits('broken')];
    lab.later(DAY + 1);
    give();
    await until(() => visits('broken') > broken, 'another try');
    expect(visits('photos')).toBe(photos);
    site('photos', png(192));
    give('1.1');
    await until(() => isFound('photos') && logoOf('photos') !== first, 'the icon of the new version');
    await until(() => kept().length === 1, 'the old file to leave');
    const later = visits('photos');
    lab.later(14 * DAY + 1);
    give('1.1');
    await until(() => visits('photos') > later, 'the visit after two weeks');
    await new Promise((done) => setTimeout(done, 60));
    delete web.sites[host('photos')];
    lab.later(14 * DAY + 1);
    give('1.1');
    await until(() => visits('photos') > later + 1, 'a visit that fails');
    await new Promise((done) => setTimeout(done, 30));
    expect(isFound('photos')).toBe(true);
  });

  it('remembers what it found and removes it with the app', async () => {
    site('photos', png(128));
    lab.give('docker', { app: [app('photos', { link: link('photos') })] });
    start();
    await until(() => isFound('photos'));
    lab.items.flush();
    await icons.stop?.(lab.core);
    lab.core.db.close();
    web.asked.length = 0;
    begin();
    start();
    lab.give('docker', { app: [app('photos', { link: link('photos') })] });
    expect(isFound('photos')).toBe(true);
    await new Promise((done) => setTimeout(done, 60));
    expect(web.asked).toEqual([]);
    lab.give('docker', { app: [] });
    lab.later(2 * DAY);
    lab.give('docker', { app: [app('other', { link: link('other') })] });
    lab.forget('docker');
    await until(() => kept().length === 0, 'the file to leave');
  });

  it('does not count one icon for three apps behind a proxy', async () => {
    const proxy = png(64, 64, [200, 20, 20]);
    const names = ['red', 'green', 'blue', 'grey'];
    for (const name of names.slice(0, 3)) site(name, proxy);
    site('grey', png(96));
    lab.give('proxy', { route: [] });
    web.sites['127.0.0.1'] = { '/': page('<link rel="icon" href="/own.png">'), '/own.png': png(144) };
    lab.give('docker', {
      machine: [mini],
      app: names.map((name) =>
        app(name, { image: `registry.example.com/${name}`, hosts: [`${host(name)}:${web.port}`], machines: ['mini'] }),
      ),
      part: [opened('red')],
    });
    start();
    await until(() => isFound('grey') && lab.core.db.all('SELECT * FROM icons_shared').length === 1);
    await until(() => isFound('red'), 'the icon of the app itself');
    expect(logoOf('green')).toBeUndefined();
    expect(logoOf('blue')).toBeUndefined();
  });

  it('keeps one icon for copies of the same app', async () => {
    const names = ['one', 'two', 'three'];
    for (const name of names) site(name, png(64));
    lab.give('docker', {
      app: names.map((name) => app(name, { image: 'registry.example.com/shop', hosts: [`${host(name)}:${web.port}`] })),
    });
    start();
    await until(() => names.every(isFound));
  });

  it('skips the login page of another host and asks the app itself', async () => {
    web.sites['photos.example.com'] = { '*': to(web.address('auth.example.com')) };
    web.sites['auth.example.com'] = { '/': page('<link rel="icon" href="/i">'), '/i': png(200) };
    web.sites['127.0.0.1'] = { '/': page('<link rel="icon" href="/i">'), '/i': png(100) };
    lab.give('docker', {
      ...{ machine: [mini], part: [opened('photos')] },
      app: [app('photos', { hosts: [`photos.example.com:${web.port}`], machines: ['mini'] })],
    });
    start();
    await until(() => isFound('photos'));
    expect(web.asked.some((one) => one.includes('auth.example.com'))).toBe(false);
  });

  it('uses the address of an icon that a platform gives first', async () => {
    site('photos', png(128));
    web.sites['files.example.org'] = { '/photos.png': png(256) };
    lab.give('docker', {
      app: [
        app('photos', { link: link('photos'), icon: web.address('files.example.org', '/photos.png') }),
        app('box', { icon: web.address('files.example.org', '/photos.png'), logo: 'box' }),
      ],
    });
    start();
    await until(() => isFound('photos') && isFound('box'));
    expect(logoOf('photos')).toBe(logoOf('box'));
    expect(((await ask('photos')) as { logo: string }).logo).not.toBe(logoOf('photos'));
  });

  it('writes a name the way its website does, and never another name', async () => {
    site('t3code', png(64), '<title>T3 Code - Home</title>');
    site('my-notes', png(64), '<title>Great Notes</title>');
    site('given', png(64), '<title>BigShop</title>');
    lab.give('docker', {
      app: [
        app('t3code', { name: 'T3code', link: link('t3code') }),
        app('my-notes', { name: 'My notes', link: link('my-notes') }),
        app('shop', { name: 'Big Shop', link: link('given') }),
      ],
    });
    start();
    await until(() => ['t3code', 'my-notes', 'big-shop'].every(isFound));
    const names = ['t3code', 'my-notes', 'big-shop'].map((id) => lab.one('app', id).name);
    expect(names).toEqual(['T3 Code', 'My notes', 'Big Shop']);
    lab.items.rename('app', 't3code', { name: 'Editor' });
    expect(lab.one('app', 't3code').name).toBe('Editor');
  });

  it.each([
    ['T3code', ['T3 Code'], 'T3 Code'],
    ['Homeassistant', ['Overview | Home Assistant'], 'Home Assistant'],
    ['Photos', ['photos'], undefined],
    ['Photos', ['PHOTOS'], undefined],
    ['Wud', ['WUD'], 'WUD'],
    ['Photos', ['Photos 2', 'My photos'], undefined],
    ['Cafe', ['Café'], 'Café'],
  ])('spells %s from %j', (name, seen, wanted) => {
    expect(spellingOf(name, seen)).toBe(wanted);
  });

  it('visits nothing while it is switched off or an app is stopped', async () => {
    site('photos', png(64));
    lab.core.settings.get().icons = false;
    lab.give('docker', { app: [app('photos', { link: link('photos') })] });
    start();
    await new Promise((done) => setTimeout(done, 50));
    expect(await ask('photos')).toEqual({ logo: null });
    lab.core.settings.get().icons = true;
    lab.give('docker', { app: [app('photos', { link: link('photos'), state: 'stopped' })] });
    await new Promise((done) => setTimeout(done, 50));
    expect(web.asked).toEqual([]);
    lab.give('docker', { app: [app('photos', { link: link('photos') })] });
    await until(() => isFound('photos'));
  });
});
