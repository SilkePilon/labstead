import type { Imported } from '@labstead/sdk';
import { describe, expect, it } from 'vitest';
import { channelFromAddress } from '../../src/discovery/importers/channels.ts';
import { tools } from '../../src/discovery/importers/index.ts';
import { logoOf } from '../../src/discovery/importers/read/icon.ts';
import type { Inputs } from '../../src/discovery/importers/types.ts';
import { sample, samples } from './samples.ts';

const read = (id: string, inputs: Inputs) => tools.find((tool) => tool.id === id)!.read(inputs);
const linkOf = ({ links }: Imported, name: string) => links?.find((link) => link.name === name);
const fieldsOf = ({ connections }: Imported, plugin: string) =>
  connections?.find((connection) => connection.plugin === plugin)?.fields;
const checkOf = ({ checks }: Imported, name: string) => checks?.find((check) => check.name === name);
const encode = (text: string) => new TextEncoder().encode(text);

describe('Homepage', () => {
  const found = read('homepage', samples('homepage'));

  it('reads apps with both addresses, logo, container and group', () => {
    expect(linkOf(found, 'Jellyfin')).toEqual({
      name: 'Jellyfin',
      address: 'https://jellyfin.home.example',
      logo: 'jellyfin',
      group: 'Media',
      about: 'Movies and series',
      inner: 'http://jellyfin:8096',
      container: 'jellyfin',
    });
    expect(linkOf(found, 'qBittorrent')).toMatchObject({ group: 'Downloads', logo: 'qbittorrent' });
    expect(linkOf(found, 'Router')?.logo).toBeUndefined();
    expect(linkOf(found, 'Example news')).toMatchObject({ address: 'https://news.example.com/', group: 'Reading' });
  });
  it('fills in variables and keeps what each connection needs', () => {
    expect(fieldsOf(found, 'jellyfin')).toMatchObject({
      address: 'http://jellyfin:8096',
      key: 'demo000000000000000000000jellyfin',
    });
    expect(fieldsOf(found, 'qbittorrent')).toMatchObject({ username: 'alex', password: 'demo-password' });
    expect(fieldsOf(found, 'proxmox')).toMatchObject({
      username: 'homepage@pam!demo',
      password: '00000000-1111-2222-3333-444444444444',
    });
    expect(fieldsOf(found, 'docker')).toEqual({ address: 'tcp://192.0.2.30:2375' });
  });
  it('turns tabs into pages in the order of the layout', () => {
    expect(found.pages).toEqual([
      { name: 'Home', items: ['Jellyfin', 'Sonarr', 'qBittorrent'] },
      { name: 'Servers', items: ['Pi-hole', 'Proxmox', 'Home Assistant', 'Router'] },
    ]);
  });
  it('turns monitors into checks', () => {
    expect(checkOf(found, 'Jellyfin')).toMatchObject({ target: 'http://jellyfin:8096/health', type: 'http' });
    expect(checkOf(found, 'Sonarr')).toMatchObject({ target: 'sonarr', type: 'ping' });
  });
  it('reads secrets from files that a variable points at', () => {
    const files = {
      'services.yaml': encode(
        '- A:\n    - Sonarr:\n        href: http://a.example\n        widget: { type: sonarr, url: http://a.example, key: "{{HOMEPAGE_FILE_KEY}}" }\n',
      ),
      '/run/secrets/key': encode('abc'),
    };
    const variables = { HOMEPAGE_FILE_KEY: '/run/secrets/key' };
    expect(tools.find(({ id }) => id === 'homepage')!.more!({ files, variables })).toEqual(['/run/secrets/key']);
    expect(fieldsOf(read('homepage', { files, variables }), 'sonarr')?.key).toBe('abc');
  });
});

describe('Labels', () => {
  const found = read('labels', {
    files: { 'inspect.json': sample('labels/docker-inspect.json') },
    variables: { HOMEPAGE_VAR_JELLYFIN_KEY: 'secret-key' },
  });

  it('reads names, addresses and every widget of an app', () => {
    expect(linkOf(found, 'Jellyfin')).toMatchObject({
      container: 'jellyfin',
      address: 'https://jellyfin.home.example',
    });
    expect(fieldsOf(found, 'jellyfin')?.key).toBe('secret-key');
    expect(fieldsOf(found, 'sonarr')).toMatchObject({
      address: 'http://sonarr:8989',
      key: 'demo0000000000000000000000sonarr',
    });
  });
  it('reads one update rule per container', () => {
    const rules = Object.fromEntries((found.rules ?? []).map(({ container, how }) => [container, how]));
    expect(rules).toEqual({ jellyfin: 'auto', sonarr: 'manual', 'media-postgres': 'off' });
  });
  it('only uses the labels of the updater that is imported', () => {
    const labels = { 'com.centurylinklabs.watchtower.enable': 'false', 'diun.enable': 'true' };
    const inputs = { files: {}, variables: {}, containers: [{ name: 'db', labels, variables: {} }] };
    expect(read('diun', inputs).rules).toEqual([{ container: 'db', how: 'manual' }]);
    expect(read('watchtower', inputs).rules).toEqual([{ container: 'db', how: 'off' }]);
  });
});

describe('Uptime Kuma', () => {
  it.each(['uptime-kuma-1', 'uptime-kuma-2'])('reads checks and channels of %s', (folder) => {
    const found = read('uptime-kuma', samples(folder));
    expect(found.checks?.map(({ name, type, every }) => [name, type, every])).toEqual([
      ['Jellyfin', 'http', 60],
      ['Sonarr', 'http', 120],
      ['Router', 'ping', 30],
      ['SSH on NAS', 'tcp', 60],
      ['DNS', 'dns', 60],
      ['API', 'http', 60],
      ['Postgres', 'container', 60],
    ]);
    expect(checkOf(found, 'Jellyfin')).toMatchObject({ statuses: ['200-299'] });
    expect(checkOf(found, 'Sonarr')?.contains).toBe('Sonarr');
    expect(checkOf(found, 'SSH on NAS')?.target).toBe('192.0.2.30:22');
    expect(fieldsOf(found, 'ntfy')).toEqual({ address: 'https://ntfy.home.example', topic: 'demo-topic' });
    expect(found.skipped).toContain('Nightly job: the job has to call a new address');
  });
  it('says so when a file is not a database', () => {
    expect(() => read('uptime-kuma', { files: { 'kuma.db': encode('hello') }, variables: {} })).toThrow(
      'kuma.db is not an SQLite database',
    );
  });
});

describe('Homarr', () => {
  const secret = '0123456789abcdef'.repeat(4);
  it.each(['homarr-1', 'homarr-2'])('reads apps, groups and keys of %s', (folder) => {
    const found = read('homarr', { ...samples(folder), variables: { SECRET_ENCRYPTION_KEY: secret } });
    expect(linkOf(found, 'Jellyfin')).toMatchObject({
      address: 'https://jellyfin.home.example',
      logo: 'jellyfin',
      group: 'Media',
      about: 'Movies and series',
    });
    expect(found.pages).toEqual([{ name: "Alex's home", items: ['Jellyfin', 'Sonarr', 'Router'] }]);
    expect(fieldsOf(found, 'jellyfin')?.key).toBe('demo000000000000000000000jellyfin');
    expect(fieldsOf(found, 'proxmox')).toMatchObject({
      username: 'homarr@pam!demo',
      key: '00000000-1111-2222-3333-444444444444',
    });
    expect(found.skipped).toEqual([]);
  });
  it('keeps the apps when the key does not fit', () => {
    const found = read('homarr', { ...samples('homarr-2'), variables: { SECRET_ENCRYPTION_KEY: 'f'.repeat(64) } });
    expect(found.links).toHaveLength(3);
    expect(fieldsOf(found, 'pihole')).toEqual({ address: 'http://192.0.2.10' });
    expect(found.skipped).toEqual(['Keys, because the encryption key does not fit']);
  });
  it('reads boards from before version 1', () => {
    const found = read('homarr-old', samples('homarr-0.15'));
    expect(linkOf(found, 'Jellyfin')).toMatchObject({
      address: 'https://jellyfin.home.example',
      inner: 'http://jellyfin:8096',
      group: 'Media',
    });
    expect(linkOf(found, 'Router')?.address).toBe('http://192.0.2.1');
    expect(fieldsOf(found, 'sonarr')).toEqual({
      address: 'http://sonarr:8989',
      key: 'demo0000000000000000000000sonarr',
    });
    expect(found.checks).toEqual([
      { name: 'Jellyfin', target: 'http://jellyfin:8096', type: 'http', statuses: ['200', '301', '302'] },
    ]);
  });
});

describe('Dashy', () => {
  const found = read('dashy', samples('dashy'));
  it('reads all pages, sub items and checks', () => {
    expect(found.pages).toEqual([
      { name: "Alex's home", items: ['Jellyfin', 'Sonarr', 'Radarr', 'Router'] },
      { name: 'Work', items: ['Forgejo'] },
    ]);
    expect(checkOf(found, 'Jellyfin')).toMatchObject({
      target: 'http://jellyfin:8096/health',
      every: 300,
      statuses: ['200-299', '401'],
    });
    expect(found.checks?.some(({ name, type }) => name === 'Sonarr' && type === 'http')).toBe(false);
    expect(found.checks).toContainEqual({ name: 'Router', target: '192.0.2.1', type: 'ping' });
    expect(fieldsOf(found, 'pihole')).toEqual({ address: 'http://192.0.2.10', key: 'demo-pihole-key' });
    expect(fieldsOf(found, 'glances')).toEqual({ address: 'http://192.0.2.30:61208' });
  });
});

describe('Glance', () => {
  const inputs = samples('glance');
  it('asks for included files and reads them in place', () => {
    const tool = tools.find(({ id }) => id === 'glance')!;
    const { 'home.yml': home, ...files } = inputs.files;
    expect(tool.more!({ ...inputs, files })).toEqual(['/app/config/home.yml']);
    const found = tool.read({ ...inputs, files: { ...files, '/app/config/home.yml': home! } });
    expect(found.pages).toEqual([
      { name: 'Home', items: ['Jellyfin', 'Sonarr'] },
      { name: 'Servers', items: ['Jellyfin'] },
    ]);
    expect(checkOf(found, 'Jellyfin')).toMatchObject({
      target: 'http://jellyfin:8096/health',
      every: 60,
      statuses: ['200', '401'],
    });
    expect(fieldsOf(found, 'pihole')).toEqual({ address: 'http://192.0.2.10', password: 'demo-pihole-password' });
    expect(found.links?.filter(({ name }) => name === 'Jellyfin')).toEqual([
      expect.objectContaining({ container: 'jellyfin' }),
    ]);
    expect(found.skipped).toEqual(['Widget rss', 'Widget server-stats']);
  });
});

describe('Heimdall', () => {
  const expected = [
    { name: 'Media', items: ['Jellyfin', 'Sonarr'] },
    { name: 'Heimdall', items: ['Router'] },
  ];
  it('reads the database', () => {
    const found = read('heimdall', { files: { 'app.sqlite': sample('heimdall/app.sqlite') }, variables: {} });
    expect(found.pages).toEqual(expected);
    expect(fieldsOf(found, 'jellyfin')).toEqual({
      address: 'http://jellyfin:8096',
      password: 'demo000000000000000000000jellyfin',
    });
    expect(linkOf(found, 'Jellyfin')).toMatchObject({ logo: 'jellyfin', about: 'Demo app' });
  });
  it('reads the export', () => {
    const found = read('heimdall', { files: { 'export.zip': sample('heimdall/export.zip') }, variables: {} });
    expect(found.pages).toEqual(expected);
    expect(fieldsOf(found, 'sonarr')).toEqual({
      address: 'https://sonarr.home.example',
      key: 'demo0000000000000000000000sonarr',
    });
  });
});

describe('Other tools', () => {
  it('finds the export in a backup of Portainer', () => {
    const files = { 'backup.tar.gz': sample('portainer/backup.tar.gz') };
    expect(read('portainer', { files, variables: {} }).connections).toEqual([]);
    expect(() => read('portainer', { files: { 'backup.tar.gz': encode('locked') }, variables: {} })).toThrow(
      'has a password',
    );
  });
  it('reads the other servers of Dockge', () => {
    expect(read('dockge', samples('dockge')).skipped).toEqual(['The server 192.0.2.30: add it as a connection']);
  });
  it('reads alert channels of Beszel, Diun and Watchtower', () => {
    expect(fieldsOf(read('beszel', samples('beszel')), 'ntfy')).toEqual({
      address: 'https://ntfy.home.example',
      topic: 'demo-topic',
    });
    const diun = read('diun', samples('diun'));
    expect(fieldsOf(diun, 'ntfy')).toMatchObject({ address: 'https://ntfy.home.example', topic: 'demo-topic' });
    expect(fieldsOf(diun, 'discord')?.webhook).toMatch(/^https:\/\/discord\.com\/api\/webhooks\//);
    const variables = { WATCHTOWER_NOTIFICATION_URL: 'gotify://push.home.example/Aabc discord://token@123 logger://' };
    const tower = read('watchtower', { files: {}, variables });
    expect(fieldsOf(tower, 'gotify')).toEqual({ address: 'https://push.home.example', key: 'Aabc' });
    expect(fieldsOf(tower, 'discord')).toEqual({ webhook: 'https://discord.com/api/webhooks/123/token' });
    expect(tower.skipped).toEqual(['Alerts through logger']);
  });
  it('reads alert channels of WUD from its environment', () => {
    const variables = { WUD_TRIGGER_NTFY_PHONE_URL: 'https://ntfy.home.example', WUD_TRIGGER_NTFY_PHONE_TOPIC: 'demo' };
    expect(read('whats-up-docker', { files: {}, variables }).connections).toEqual([
      { plugin: 'ntfy', name: 'phone', fields: { address: 'https://ntfy.home.example', topic: 'demo' } },
    ]);
  });
  it('understands addresses of channels', () => {
    expect(channelFromAddress('ntfy://alex:pass@ntfy.home.example:8080/topic?scheme=http')?.fields).toEqual({
      address: 'http://ntfy.home.example:8080',
      topic: 'topic',
      username: 'alex',
      password: 'pass',
    });
    expect(channelFromAddress('telegram://1:abc@telegram?chats=42,43')?.fields).toEqual({ key: '1:abc', chat: '42' });
    expect(channelFromAddress('nonsense')).toBeUndefined();
  });
  it('reads the names of logos', () => {
    const names = [
      'jellyfin.png',
      'sh-jellyfin',
      'hl-jellyfin',
      'di:jellyfin.png',
      'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/jellyfin.svg',
    ];
    expect(new Set(names.map(logoOf))).toEqual(new Set(['jellyfin']));
    for (const name of [
      'mdi-router',
      'si:proxmox',
      'fas fa-film',
      'favicon',
      'https://example.com/a.png',
      '/icons/x.png',
      undefined,
    ])
      expect(logoOf(name)).toBeUndefined();
  });
});
