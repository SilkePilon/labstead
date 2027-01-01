import type { StoreField } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import { home, who } from './home.ts';

const signal = new AbortController().signal;
type Home = ReturnType<typeof home>;
const call = async (name: string, { core }: Home, input: object) =>
  (core.handlers as Record<string, (input: object, who: never, signal: AbortSignal) => unknown>)[name]!(
    input,
    who,
    signal,
  ) as Promise<any>;
const open = (one: Home, id: string, target?: string) => call('store.app', one, { id, target });
const valuesOf = (fields: StoreField[]) => Object.fromEntries(fields.map(({ id, default: first = '' }) => [id, first]));
const field = (fields: StoreField[], id: string) => fields.find((one) => one.id === id)?.default;

describe('the list', () => {
  it('shows apps and which of them run already', async () => {
    const one = home();
    one.running('media', 'docker.io/linuxserver/sonarr:4');
    const apps = (await call('store.apps', one, {})) as { id: string; installed?: string; memory: number }[];
    expect(apps.length).toBeGreaterThan(80);
    expect(apps.find(({ id }) => id === 'sonarr')).toMatchObject({ installed: 'media', memory: 512, logo: 'sonarr' });
    expect(apps.find(({ id }) => id === 'radarr')?.installed).toBeUndefined();
  });
  it('knows an app under another image name', async () => {
    const one = home();
    one.running('passwords', 'vaultwarden/server:1.37.5-alpine');
    expect((await open(one, 'vaultwarden')).app.installed).toBe('passwords');
  });
});

describe('the settings', () => {
  it('start with what similar apps use', async () => {
    const one = home();
    const mounts = [
      { inside: '/tv', outside: '/mnt/pool/shows' },
      { inside: '/data/downloads', outside: '/mnt/pool/incoming' },
    ];
    one.core.answer('inspect.read', () => ({ variables: { PUID: '1001', PGID: '100' } }));
    one.running('library', 'lscr.io/linuxserver/bazarr:1', { mounts, ports: [{ inside: 1, outside: 8989 }] });
    const { fields, targets, wants } = await open(one, 'sonarr');
    expect(targets).toEqual([{ id: 'docker-1', name: 'mini', plugin: 'docker', logo: 'docker' }]);
    expect(valuesOf(fields)).toEqual({
      ...{ 'folder-series': '/mnt/pool/shows', 'folder-downloads': '/mnt/pool/incoming' },
      ...{ port: '8990', data: '', user: '1001', group: '100', zone: 'Europe/Amsterdam' },
    });
    expect(wants.find(({ must }: { must: boolean }) => must)).toMatchObject({ what: 'download client', here: [] });
  });
  it('make a new password every time, and only show those a person needs', async () => {
    const one = home();
    const [first, second] = [await open(one, 'nextcloud'), await open(one, 'nextcloud')];
    const password = field(first.fields, 'secret-admin')!;
    expect(password).toMatch(/^[\w]{20}$/);
    expect(field(second.fields, 'secret-admin')).not.toBe(password);
    expect(first.fields.some(({ id }: StoreField) => id === 'secret-database')).toBe(false);
  });
  it('are refused when they are wrong', async () => {
    const one = home();
    const values = (change: object) => ({ id: 'sonarr', target: 'docker-1', values: change });
    await expect(call('store.plan', one, values({ port: '99999' }))).rejects.toThrow('Port: Use a number');
    await expect(call('store.plan', one, values({ 'folder-series': 'shows' }))).rejects.toThrow('full path');
    await expect(call('store.plan', one, values({ 'folder-series': '/a:/b' }))).rejects.toThrow('full path');
    await expect(call('store.plan', one, { ...values({}), target: 'moon' })).rejects.toThrow(
      'cannot be installed there',
    );
  });
});

describe('the plan', () => {
  const planned = async (one: Home, id: string, change: object = {}) => {
    const { fields, targets } = await open(one, id);
    const answer = await call('store.plan', one, {
      id,
      target: targets[0].id,
      values: { ...valuesOf(fields), ...change },
    });
    return { ...answer, app: one.plans.at(-1)!.app, fields };
  };
  it('fills in addresses, passwords and folders', async () => {
    const one = home();
    const { app, files, warnings } = await planned(one, 'paperless-ngx', { data: '/mnt/apps/' });
    const [main, database] = app.services;
    const value = (name: string) => main.variables.find((variable: { name: string }) => variable.name === name);
    expect(main).toMatchObject({ name: 'paperless-ngx', needs: ['database', 'cache'] });
    expect(main.ports).toEqual([{ inside: 8000, outside: 8010, web: true }]);
    expect(value('PAPERLESS_URL').value).toBe('http://192.0.2.10:8010');
    expect(value('PAPERLESS_DBPASS')).toMatchObject({
      secret: 'paperless-ngx',
      value: expect.stringMatching(/^\w{32}$/),
    });
    expect(database.variables.find(({ name }: { name: string }) => name === 'POSTGRES_PASSWORD').value).toBe(
      value('PAPERLESS_DBPASS').value,
    );
    expect(database.ports).toEqual([{ inside: 5432, inner: true }]);
    expect(database.volumes).toEqual([
      { name: 'database', path: '/var/lib/postgresql', host: '/mnt/apps/paperless-ngx/database' },
    ]);
    expect(main.volumes).toContainEqual({
      name: 'media',
      path: '/usr/src/paperless/media',
      size: '50Gi',
      host: '/mnt/apps/paperless-ngx/media',
    });
    expect(files[0].after).toBe('KEY=••••••••\n');
    expect(warnings).toEqual([]);
  });
  it('warns about processor, memory, ports, missing apps and plain HTTP', async () => {
    const one = home();
    one.core.put('machine', [
      { id: 'mini', name: 'mini', from: one.from, arch: 'arm', memorySize: 2 ** 30, memoryUsed: 2 ** 29 },
    ]);
    one.running('dns', 'example/dns:1', {
      ports: [
        { inside: 53, outside: 53 },
        { inside: 80, outside: 8989 },
      ],
    });
    const sonarr = await planned(one, 'sonarr', { port: '8989' });
    expect(sonarr.warnings).toEqual(
      expect.arrayContaining([
        'There is no image of Sonarr for the arm processor of mini',
        'Port 8989 is used by dns',
        expect.stringMatching(/^Sonarr needs a download client, such as /),
      ]),
    );
    expect((await planned(one, 'pihole')).warnings).toContain('Pi-hole needs port 53, which is used by dns');
    expect((await planned(one, 'vaultwarden')).warnings).toContainEqual(
      expect.stringContaining('only works over HTTPS'),
    );
    expect((await planned(one, 'immich')).warnings).toContain(
      'Immich needs about 6 GB of memory, and mini has 512 MB free',
    );
  });
  it('gives a device only when it is wanted', async () => {
    const one = home();
    expect((await planned(one, 'jellyfin')).app.services[0].devices).toBeUndefined();
    expect((await planned(one, 'jellyfin', { 'device-gpu': 'true' })).app.services[0].devices).toEqual(['/dev/dri']);
    const stick = await planned(one, 'zigbee2mqtt', { 'device-adapter': '/dev/serial/by-id/usb-1' });
    expect(stick.app.services[0].devices).toEqual(['/dev/serial/by-id/usb-1:/dev/ttyACM0']);
  });
  it('uses the domain of the other apps on a cluster, and asks for the machine when it matters', async () => {
    const one = home({ via: 'kubernetes' });
    one.core.put('machine', [{ id: 'nas', name: 'nas', from: one.from }]);
    one.running('notes', 'example/notes:1');
    one.core.put('route', [{ id: 'notes', host: 'notes.home.example', app: 'notes', encrypted: true }]);
    expect((await open(one, 'mealie')).targets).toEqual([expect.objectContaining({ id: 'docker-1', name: 'Home' })]);
    const { app, fields } = await planned(one, 'mealie');
    expect(fields.some(({ id }: StoreField) => id === 'port' || id === 'data')).toBe(false);
    expect(app.services[0].variables).toContainEqual({ name: 'BASE_URL', value: 'https://mealie.home.example' });
    expect((await open(one, 'jellyfin')).targets.map(({ id }: { id: string }) => id)).toEqual([
      'docker-1 mini',
      'docker-1 nas',
    ]);
    expect((await open(one, 'dozzle')).targets).toEqual([]);
  });
});

describe('installing', () => {
  const install = async (one: Home, id: string) => {
    const { fields, targets } = await open(one, id);
    await call('store.install', one, { id, target: targets[0].id, values: valuesOf(fields) });
    return one.tasks.at(-1)!;
  };
  it('starts the app and connects its plugin with the known password', async () => {
    const connected: unknown[] = [];
    const finds = () => [{ plugin: 'pihole', finds: [{ images: ['pihole/pihole', 'pi-hole/pihole'], port: 80 }] }];
    const connect = async (input: unknown) => connected.push(input);
    const one = home({ plugins: { finds, connect } });
    one.core.answer('installer.install', () => one.running('pihole', 'ghcr.io/pi-hole/pihole:2026.12.0'));
    const { run } = await install(one, 'pihole');
    await expect(run).resolves.toEqual({ app: 'pihole', connected: ['pihole'] });
    const password = one.plans
      .at(-1)!
      .app.services[0]!.variables.find(({ secret }: { secret?: string }) => secret).value;
    expect(connected).toEqual([{ plugin: 'pihole', app: 'pihole', fields: { password }, from: 'found' }]);
  });
  it('commits the files in a GitOps home and continues after the merge', async () => {
    const one = home();
    const git = {
      path: 'apps/it-tools/web.yaml',
      before: '',
      after: 'kind: Deployment\n',
      repo: 'https://git.example/alex/home.git',
    };
    const secret = { path: 'it-tools/secrets.yaml', before: '', after: 'kind: Secret\n' };
    one.core.answer('installer.plan', () => ({ files: [git, secret], warnings: [] }));
    const orders: unknown[] = [];
    one.core.changes.run = async (order) => {
      orders.push(order);
      return { id: 'c7', state: 'open', link: 'https://git.example/pulls/7' } as never;
    };
    const { run } = await install(one, 'it-tools');
    await expect(run).resolves.toEqual({ change: 'c7', state: 'open', link: 'https://git.example/pulls/7' });
    expect(orders).toEqual([expect.objectContaining({ title: 'Install IT Tools', type: 'install', files: [git] })]);
    const installs = () => one.core.calls.filter(({ path }) => path.join('.') === 'installer.install');
    expect(installs().map(({ args }) => args)).toEqual([expect.objectContaining({ files: [secret] })]);
    one.core.answer('installer.install', () => one.running('it-tools', 'ghcr.io/corentinth/it-tools:2024'));
    one.core.bus.emit('change', { change: { id: 'c7', state: 'done' } as never });
    await expect(one.tasks.at(-1)!.run).resolves.toEqual({ app: 'it-tools', connected: [] });
    one.core.bus.emit('change', { change: { id: 'c7', state: 'done' } as never });
    expect(installs()).toHaveLength(2);
  });
  it('keeps the port of an app that is still being installed', async () => {
    const one = home();
    let ready = () => {};
    one.core.answer('installer.install', () => new Promise<void>((done) => (ready = done)));
    await install(one, 'grafana');
    const { fields, targets } = await open(one, 'adguard-home');
    expect(field(fields, 'port')).toBe('3001');
    const values = { ...valuesOf(fields), port: '3000' };
    await expect(call('store.install', one, { id: 'adguard-home', target: targets[0].id, values })).rejects.toThrow(
      'Port 3000 is for Grafana, which is being installed',
    );
    await expect.poll(() => one.core.calls.some(({ path }) => path[1] === 'install')).toBe(true);
    one.running('grafana', 'grafana/grafana:13.3.4');
    ready();
  });
  it('does not install the same app twice at once', async () => {
    const one = home();
    one.core.answer('installer.install', () => one.running('it-tools', 'ghcr.io/corentinth/it-tools:2024'));
    const first = install(one, 'it-tools');
    await expect(install(one, 'it-tools')).rejects.toThrow('being installed already');
    await (await first).run;
  });
});

describe('removing', () => {
  it('asks the plugin that runs the app, or changes the repository', async () => {
    const one = home();
    one.running('shop', 'example/shop:1');
    await call('store.remove', one, { app: 'shop', data: false });
    await one.tasks.at(-1)!.run;
    expect(one.core.calls.at(-1)).toMatchObject({ path: ['installer', 'remove'], args: { data: false } });
    one.running('notes', 'example/notes:1', { gitops: 'notes' });
    const files = [{ path: 'apps/notes/web.yaml', before: 'a', after: '', repo: 'https://git.example/alex/home.git' }];
    one.core.answer('installer.planRemove', () => ({ files, warnings: ['The volumes stay'] }));
    await call('store.remove', one, { app: 'notes', data: true });
    await expect(one.tasks.at(-1)!.run).resolves.toMatchObject({ change: 'c1' });
    expect(one.tasks.at(-1)!.notes).toEqual(['The volumes stay']);
    await expect(call('store.remove', one, { app: 'gone', data: true })).rejects.toThrow('no longer exists');
  });
});
