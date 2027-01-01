import { describe, expect, test } from 'vitest';
import {
  dependabot,
  importDependabot,
  importRenovate,
  importWatchtower,
  readLoose,
  renovate,
  scheduleText,
} from '../../src/updates/others/files.ts';
import { createOthers } from '../../src/updates/others/index.ts';
import { updaters } from '../../src/updates/others/list.ts';

const config = `// the rules of this home
{
  $schema: "https://docs.renovatebot.com/renovate-schema.json",
  extends: ["config:recommended"], // not "enabled: true"
  schedule: ["after 2am and before 6am"],
  minimumReleaseAge: "3 days",
  prConcurrentLimit: 5,
  packageRules: [
    { matchUpdateTypes: ["patch", "minor", "digest"], automerge: true, enabled: true },
    { matchPackageNames: ["postgres"], matchUpdateTypes: ["major"], enabled: false },
    { matchPackageNames: ["ghcr.io/acme/*"], enabled: false },
  ],
}
`;

describe('Renovate', () => {
  test('is switched off and on with one line, comments stay', () => {
    const off = renovate.off(config);
    expect(renovate.isOn(config)).toBe(true);
    expect(renovate.isOn(off)).toBe(false);
    expect(off.split('\n').filter((line) => !config.split('\n').includes(line))).toEqual(['  enabled: false,']);
    expect(renovate.on(off)).toBe(config);
  });
  test('keeps plain JSON valid', () => {
    const json = '{\n  "extends": ["config:recommended"]\n}\n';
    expect(JSON.parse(renovate.off(json))).toEqual({ enabled: false, extends: ['config:recommended'] });
  });
  test('changes an existing value, not one further down', () => {
    const text = '{ "packageRules": [{ "enabled": true }], "enabled": true }';
    expect(JSON.parse(renovate.off(text))).toEqual({ packageRules: [{ enabled: true }], enabled: false });
  });
  test('its rules are imported', () => {
    const { rules, policies } = importRenovate(config);
    expect(rules).toEqual({
      small: 'auto',
      major: 'manual',
      age: 3,
      window: { from: '02:00', to: '06:00' },
      parallel: 3,
    });
    const policyOf = (name: string) => policies.find(({ match }) => match.test(name))?.policy;
    expect(policyOf('postgres')).toEqual({ pin: true });
    expect(policyOf('ghcr.io/acme/tool')).toEqual({ how: 'off' });
    expect(policyOf('redis')).toBeUndefined();
  });
  test('a broken file is no reason to fail', () => expect(readLoose('{ a: [')).toBeUndefined());
});

describe('Dependabot', () => {
  const file = `version: 2
updates:
  # containers
  - package-ecosystem: docker-compose
    directory: /
    cooldown:
      default-days: 3
    ignore:
      - dependency-name: postgres
        update-types: [version-update:semver-major]
  - package-ecosystem: github-actions # stays
    directory: /
`;
  test('only its container part is removed', () => {
    const off = dependabot.off(file)!;
    expect(dependabot.isOn(file)).toBe(true);
    expect(dependabot.isOn(off)).toBe(false);
    expect(off).toContain('github-actions # stays');
  });
  test('the file goes away when nothing is left', () =>
    expect(dependabot.off('version: 2\nupdates:\n  - package-ecosystem: docker\n    directory: /\n')).toBeNull());
  test('its rules are imported', () => {
    const { rules, policies } = importDependabot(file);
    expect(rules).toMatchObject({ small: 'manual', age: 3 });
    expect(policies[0]!.policy).toEqual({ pin: true });
  });
});

describe('Watchtower', () => {
  test.each([
    [{ WATCHTOWER_SCHEDULE: '0 0 4 * * *' }, 'Every day at 04:00'],
    [{ WATCHTOWER_POLL_INTERVAL: '3600' }, 'Every hour'],
    [{ WATCHTOWER_POLL_INTERVAL: '21600' }, 'Every 6 hours'],
    [{}, 'Every day'],
  ])('%j: %s', (values, text) => expect(scheduleText(values as Record<string, string>)).toBe(text));
  test('its schedule becomes the window', () =>
    expect(
      importWatchtower({ WATCHTOWER_SCHEDULE: '0 30 4 * * *', WATCHTOWER_DISABLE_CONTAINERS: 'db cache' }),
    ).toMatchObject({
      rules: { window: { from: '04:30', to: '06:30' } },
      policies: [{ policy: { how: 'off' } }, { policy: { how: 'off' } }],
    }));
});

describe('recognising services', () => {
  const rows: [image: string, id: string | undefined][] = [
    ['containrrr/watchtower', 'watchtower'],
    ['nicholas-fedor/watchtower', 'watchtower'],
    ['getwud/wud', 'whats-up-docker'],
    ['moghtech/komodo-core', 'komodo'],
    ['portainer/portainer-ce', 'portainer'],
    ['portainer/agent', undefined],
    ['keelhq/keel', 'keel'],
    ['argoprojlabs/argocd-image-updater', 'argocd-image-updater'],
    ['fluxcd/image-automation-controller', 'flux'],
    ['fluxcd/source-controller', undefined],
    ['rancher/system-upgrade-controller', 'system-upgrade-controller'],
    ['renovate/renovate', 'renovate'],
    ['crazymax/diun', undefined],
    ['keeweb/keeweb', undefined],
  ];
  test.each(rows)('%s: %s', (path, id) =>
    expect(updaters.find(({ signals }) => signals.image?.test(path))?.id).toBe(id),
  );
  const machines = (id: string) => updaters.find((one) => one.id === id)!.signals.machine!.active;
  test('Unattended Upgrades is active when it is set and its timer runs', () => {
    expect(machines('unattended-upgrades').test('APT::Periodic::Unattended-Upgrade "1";\nenabled\n')).toBe(true);
    expect(machines('unattended-upgrades').test('APT::Periodic::Unattended-Upgrade "0";\nenabled\n')).toBe(false);
    expect(machines('unattended-upgrades').test('APT::Periodic::Unattended-Upgrade "1";\ndisabled\n')).toBe(false);
  });
  test('DNF Automatic is active when it installs', () => {
    expect(machines('dnf-automatic').test('enabled dnf5-automatic.timer\napply_updates = yes\n')).toBe(true);
    expect(machines('dnf-automatic').test('enabled dnf5-automatic.timer\napply_updates = no\n')).toBe(false);
    expect(machines('dnf-automatic').test('enabled dnf-automatic-install.timer\n')).toBe(true);
  });
});

test.each([
  ['zincati', 'enabled zincati.service\n', true],
  ['zincati', '', false],
  ['rpm-ostree-automatic', 'enabled rpm-ostreed-automatic.timer\nAutomaticUpdatePolicy=stage\n', true],
  ['rpm-ostree-automatic', 'enabled rpm-ostreed-automatic.timer\nAutomaticUpdatePolicy=check\n', false],
  ['transactional-update', 'enabled transactional-update.timer\n', true],
])('%s with %j is active: %s', (id, out, active) =>
  expect(updaters.find((one) => one.id === id)!.signals.machine!.active.test(out)).toBe(active),
);

interface Scene {
  apps?: { id: string; repo?: string; image?: string; state?: string; from?: { connection: string }[] }[];
  connections?: Record<string, string>;
  answered?: Set<string>;
  kept?: Map<string, unknown>;
  clock?: { now: number };
  ids?: string[];
}
const homeWith = (files: () => Record<string, string>, place: object, pulls: object[] = [], scene: Scene = {}) => {
  let tell: (event: object) => void = () => {};
  const { kept = new Map(), clock = { now: 1 }, ids = ['renovate', 'dependabot'] } = scene;
  const apps = () =>
    (scene.apps ?? [{ id: 'a', repo: 'https://code.example/alex/homelab' }]).map((app) => ({
      name: app.id,
      from: [{ connection: 'argo' }],
      ...app,
    }));
  const reads = { count: 0 };
  const core = {
    log: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
    bus: { on: (name: string, run: (event: object) => void) => name === 'connection' && (tell = run) },
    items: {
      all: (kind: { id?: string }) => (kind.id === 'app' ? apps() : kind.id === 'pullRequest' ? pulls : []),
      one: (_kind: unknown, id: string) => apps().find((app) => app.id === id),
      answered: (id: string) => scene.answered?.has(id) ?? true,
    },
    plugins: {
      catalog: () => [],
      connections: () =>
        Object.entries(scene.connections ?? {}).map(([id, state]) => ({ id, plugin: id.replace(/-.*/, ''), state })),
      connection: (id: string) => core.plugins.connections().find((one) => one.id === id),
      loaded: (plugin: string) => ({
        plugin: plugin === 'code' ? { git: {} } : {},
        entry: { provides: plugin === 'argo' ? ['app'] : [] },
      }),
      able: () => undefined,
    },
    repos: {
      find: async () => ({ folders: [], pulls: 'pull request', ...place }),
      tree: async () => {
        reads.count++;
        return Object.keys(files()).map((path) => ({ path }));
      },
      read: async (_address: string, path: string) => files()[path],
    },
    access: { system: () => ({}) },
  };
  const store = {
    cache: { get: () => undefined, set() {} },
    value: (name: string) => kept.get(name),
    put: (name: string, content: unknown) => kept.set(name, JSON.parse(JSON.stringify(content))),
  };
  const others = createOthers(core as never, store as never, () => clock.now, {
    ...{ wanted: () => [], setup: async () => undefined, import() {}, changed() {} },
    kinds: updaters.filter(({ id }) => ids.includes(id)),
  });
  const round = async (ahead = 15_000) => {
    clock.now += ahead;
    await others.look();
    others.settle();
    return others.manager();
  };
  return { others, tell: (event: object) => tell(event), round, reads };
};
const rules = '{ "extends": ["config:recommended"] }';

test('looks again when the repository can be read after all', async () => {
  let open = false;
  const refuse = () => {
    throw new Error('Not connected');
  };
  const { others, tell } = homeWith(() => (open ? { 'renovate.json': rules } : refuse()), {});
  expect(await others.list()).toMatchObject([{ id: 'renovate', active: false }, { active: false }]);
  open = true;
  expect(await others.list()).toMatchObject([{ active: false }, { active: false }]);
  tell({ connection: { id: 'code-1', plugin: 'code', state: 'connected' } });
  expect(await others.list()).toMatchObject([{ id: 'renovate', active: true }, { active: false }]);
});

const bot = 'version: 2\nupdates:\n  - package-ecosystem: docker\n    directory: /\n';
test.each([
  ['.github', { renovate: true, dependabot: true }],
  ['.gitlab', { renovate: false, dependabot: false }],
  ['.forgejo', { renovate: false, dependabot: false }],
])('only reads the folder of the service itself: %s', async (folder, active) => {
  const files = { '.github/renovate.json': rules, '.github/dependabot.yml': bot };
  const found = await homeWith(() => files, { folders: [folder] }).others.list();
  expect(Object.fromEntries(found.map((one) => [one.id, one.active]))).toEqual(active);
  const own = await homeWith(() => ({ [`${folder}/renovate.jsonc`]: rules }), { folders: [folder] }).others.list();
  expect(own).toMatchObject([{ id: 'renovate', active: true }, { active: false }]);
});

test('counts the requests of a bot with another name, in the words of the service', async () => {
  const pulls = [
    { state: 'pending', author: 'update-bot', branch: 'renovate/memos-1.x' },
    { state: 'pending', author: 'alex', branch: 'feature' },
  ];
  const files = { 'renovate.json': rules };
  const textOf = async (place: object) =>
    (await homeWith(() => files, place, pulls).others.list())[0]!.facts.map(({ text }) => text);
  expect(await textOf({ pulls: 'merge request' })).toContain('1 open merge request');
  expect(await textOf({ pulls: null })).toEqual(['renovate.json', 'No checks and no rollback']);
});

describe('another updater stays known', () => {
  const HOUR = 3_600_000;
  const refuse = (): never => {
    throw new Error('The service did not answer');
  };

  test('while connections come and go', async () => {
    const { others, tell, round, reads } = homeWith(() => ({ 'renovate.json': rules }), {});
    expect(await round()).toBe('renovate');
    const before = reads.count;
    for (const id of ['prometheus', 'loki', 'sonarr']) {
      tell({ connection: { id, plugin: id, state: 'failed' } });
      tell({ connection: { id, plugin: id, state: 'connected' } });
      expect(others.manager()).toBe('renovate');
      expect(others.covering('app')?.id).toBe('renovate');
      expect(await round()).toBe('renovate');
    }
    expect(reads.count).toBe(before);
  });

  test('while the repository cannot be read, and no longer than that', async () => {
    let files: () => Record<string, string> = () => ({ 'renovate.json': rules });
    const { others, tell, round } = homeWith(() => files(), {});
    expect(await round()).toBe('renovate');
    files = refuse;
    expect(await round(2 * HOUR)).toBe('renovate');
    expect((await others.list())[0]).toMatchObject({ id: 'renovate', active: true });
    files = () => ({ 'renovate.json': '{ "enabled": false }' });
    tell({ connection: { id: 'code-1', plugin: 'code', state: 'connected' } });
    expect(await round()).toBe('site');
  });

  test('but not forever when nobody can read it', async () => {
    let files: () => Record<string, string> = () => ({ 'renovate.json': rules });
    const { round } = homeWith(() => files(), {});
    expect(await round()).toBe('renovate');
    files = refuse;
    expect(await round(6 * 24 * HOUR)).toBe('renovate');
    expect(await round(2 * 24 * HOUR)).toBe('site');
  });

  test('over a restart, before any app is known', async () => {
    const kept = new Map<string, unknown>();
    const answered = new Set(['argo']);
    const connections: Record<string, string> = { argo: 'connected' };
    const files = () => ({ 'renovate.json': rules });
    expect(await homeWith(files, {}, [], { kept, connections, answered }).round()).toBe('renovate');
    expect(JSON.stringify(kept.get('others'))).not.toContain('extends');

    answered.clear();
    connections.argo = 'connecting';
    const scene: Scene = { kept, connections, answered, apps: [] };
    const next = homeWith(files, {}, [], scene);
    expect(next.others.manager()).toBe('renovate');
    expect(await next.round()).toBe('renovate');
    connections.argo = 'failed';
    expect(await next.round(2 * HOUR)).toBe('renovate');
    connections.argo = 'connected';
    answered.add('argo');
    scene.apps = [{ id: 'a', repo: 'https://code.example/alex/homelab' }];
    expect(await next.round()).toBe('renovate');
    scene.apps = [{ id: 'a' }];
    expect(await next.round()).toBe('site');
  });

  test('is unknown on the first start until every source of apps has answered', async () => {
    const answered = new Set<string>();
    const connections = { argo: 'connecting' };
    const kept = new Map<string, unknown>();
    const scene: Scene = { kept, connections, answered, apps: [] };
    const { others, round } = homeWith(() => ({ 'renovate.json': rules }), {}, [], scene);
    expect(others.manager()).toBe('unknown');
    expect(await round()).toBe('unknown');
    scene.apps = [{ id: 'a', repo: 'https://code.example/alex/homelab' }];
    expect(await round()).toBe('renovate');
    expect(kept.get('others')).toMatchObject([{ id: 'renovate' }]);
    answered.add('argo');
    expect(await round()).toBe('renovate');
  });

  test('a source that never answers does not hold up the updates', async () => {
    const scene: Scene = { connections: { argo: 'connecting' }, answered: new Set(), apps: [] };
    const { round } = homeWith(() => ({}), {}, [], scene);
    expect(await round()).toBe('unknown');
    expect(await round(3 * 60_000)).toBe('site');
  });

  test('is found when its app or repository shows up later', async () => {
    const scene: Scene = { apps: [{ id: 'a' }], ids: ['renovate', 'watchtower'] };
    const { round } = homeWith(() => ({ 'renovate.json': rules }), {}, [], scene);
    expect(await round()).toBe('site');
    scene.apps = [{ id: 'a' }, { id: 'tower', image: 'containrrr/watchtower:latest' }];
    expect(await round()).toBe('watchtower');
    scene.apps = [{ id: 'a', repo: 'https://code.example/alex/homelab' }];
    expect(await round()).toBe('renovate');
  });

  test('an app that is gone only counts when its source says so', async () => {
    const connections: Record<string, string> = { docker: 'connected' };
    const tower = { id: 'tower', image: 'containrrr/watchtower:latest', from: [{ connection: 'docker' }] };
    const scene: Scene = { apps: [tower], connections, ids: ['watchtower'] };
    const { round } = homeWith(() => ({}), {}, [], scene);
    expect(await round()).toBe('watchtower');
    scene.apps = [];
    connections.docker = 'failed';
    expect(await round()).toBe('watchtower');
    connections.docker = 'connected';
    expect(await round(2 * HOUR)).toBe('site');
  });
});
