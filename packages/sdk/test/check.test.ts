import { expect, test } from 'vitest';
import { checkKind } from '../src/check/kinds.ts';
import { Report } from '../src/check/problem.ts';
import { checkItems, checkPlugin, type Problem } from '../src/check.ts';
import {
  app,
  defineKind,
  definePlugin,
  machine,
  type Plugin,
  part,
  percent,
  standardKinds,
  text,
} from '../src/index.ts';
import { toEntry } from '../src/manifest.ts';

const good = definePlugin({
  id: 'cinema',
  name: 'Cinema',
  what: 'Movies and series',
  about: 'Shows active streams and restarts the server.',
  group: 'Media',
  logo: 'jellyfin',
  provides: { app },
  reach: ['api.example.com'],
  connect: {
    fields: { address: { type: 'address' }, key: { type: 'secret', label: 'API key' } },
    headers: { 'X-Key': '{key}' },
    guide: {
      get: 'Get API key',
      steps: ['Open *Dashboard*, then *API Keys*', 'Copy the key from the list'],
      access: 'Read only',
      docs: 'https://docs.example.com/',
    },
    test: async () => {},
  },
  collect: { apps: { every: '30s', run: async () => ({ app: [] }) } },
  actions: { restart: { on: 'app', run: async () => {} } },
}) as unknown as Plugin;

const change = (patch: object) => ({ ...good, ...patch }) as Plugin;
const errors = (problems: Problem[]) =>
  problems.filter(({ level }) => level === 'error').map(({ where, text }) => `${where}: ${text}`);

test('accepts a good plugin', () => {
  expect(checkPlugin(good)).toEqual([]);
});

test('reads a declaration without its functions', () => {
  const declared = JSON.parse(
    JSON.stringify(good, (_key, value) => (typeof value === 'function' ? { $function: true } : value)),
  );
  expect(checkPlugin(declared)).toEqual([]);
});

test.each<[string, object, unknown]>([
  ['a word for the reader', { what: 'Your movies' }, 'what: "Your movies" says "Your"'],
  ['a label with a full stop', { what: 'Movies.' }, 'what: "Movies." is a label'],
  ['a small first letter', { what: 'movies' }, 'what: "movies" starts with a small letter'],
  ['a dash', { about: 'Movies — and series.' }, 'about: "Movies — and series." has a dash'],
  ['no picture', { logo: undefined }, 'logo: The plugin has no picture'],
  ['an unknown icon', { icon: 'rocket' }, 'icon: There is no icon "rocket"'],
  ['an unknown group', { group: 'Fun' }, 'group: There is no group "Fun"'],
  ['everything in reach', { reach: ['*.com'] }, 'reach.*.com: This allows far too much'],
  [
    'a link in reach',
    { reach: ['https://api.example.com/v1'] },
    'reach.https://api.example.com/v1: This is not a host',
  ],
  ['a private address in reach', { reach: ['192.168.1.4'] }, 'reach.192.168.1.4: This is an address in one network'],
  [
    'an unknown placeholder in reach',
    { reach: ['{site}.example.com'] },
    'reach.{site}.example.com: {site} is not a field of the connection',
  ],
  [
    'a collector that runs too often',
    { collect: { apps: { every: '1s', run() {} } } },
    'collect.apps: Every 1s is too often',
  ],
  ['a wrong interval', { collect: { apps: { every: '5 min', run() {} } } }, 'collect.apps: "5 min" is not a time'],
  ['nothing that collects', { collect: {} }, 'provides: Nothing collects the kinds in provides'],
  [
    'an action without a name',
    { actions: { polish: { on: 'app', run() {} } } },
    'actions.polish: The action has no name for App',
  ],
  [
    'a delete with a small permission',
    { actions: { clear: { name: 'Delete app', on: 'app', permission: 'restart', run() {} } } },
    'actions.clear: "Delete app" deletes something, but asks for "restart"',
  ],
  [
    'a delete without a question',
    { actions: { clear: { name: 'Delete app', on: 'app', permission: 'delete', run() {} } } },
    'actions.clear: This cannot be undone and asks nothing',
  ],
  [
    'a state that does not exist',
    { actions: { restart: { on: 'app', when: { state: ['broken'] }, run() {} } } },
    'actions.restart.when: "broken" is not a value of state',
  ],
  [
    'a setting without a default',
    { settings: { days: { type: 'count' } } },
    'settings.days: The setting has no default',
  ],
  [
    'a log reader for another kind',
    { logs: { on: ['machine'], read() {} } },
    'logs: "machine" is not in provides or sees',
  ],
  [
    'a small list',
    { widgets: [{ id: 'apps', what: 'All apps', title: 'Apps', reads: 'app', shows: ['list'], size: 'small' }] },
    'widgets.apps: A list does not fit in a small widget',
  ],
  [
    'a field that does not exist',
    {
      widgets: [{ id: 'apps', what: 'All apps', title: 'Apps', reads: 'app.speed', shows: ['number'], size: 'small' }],
    },
    expect.stringContaining('widgets.apps: "speed" is not a field of app'),
  ],
])('refuses %s', (_name, patch, expected) => {
  expect(errors(checkPlugin(change(patch)))).toContainEqual(expected);
});

test('refuses a bad guide', () => {
  const connect = {
    ...good.connect,
    guide: { get: 'Key', steps: ['Open the *Dashboard'], access: 'Read only', wide: true, docs: 'http://example.com' },
  };
  expect(errors(checkPlugin(change({ connect })))).toEqual(
    expect.arrayContaining([
      'connect.guide.get: "Key" is a button',
      'connect.guide.steps: There are 1 steps',
      'connect.guide.steps.1: "Open the *Dashboard" has an open *',
      'connect.guide: The key may do more than needed',
      'connect.guide.docs: The link to the official documentation is missing',
    ]),
  );
});

test('refuses a secret that is not a secret, and a secret without a guide', () => {
  const open = { ...good.connect, fields: { address: { type: 'address' }, apiKey: { type: 'text' } }, headers: {} };
  expect(errors(checkPlugin(change({ connect: open })))).toContain(
    'connect.fields.apiKey: This looks like a secret, but everybody could read it',
  );
  expect(errors(checkPlugin(change({ connect: { ...good.connect, guide: undefined } })))).toContain(
    'connect.guide: Nobody knows where to find the key',
  );
});

test('refuses a changed shared kind', () => {
  const changed = { ...app, fields: { ...app.fields, speed: percent() } };
  expect(errors(checkPlugin(change({ provides: { app: changed } })))).toContain(
    'provides.app: "app" is the id of a shared kind',
  );
});

test('one action works on several kinds', () => {
  const provides = { app, part };
  const collect = { apps: { every: '30s', run() {} } };
  const both = change({ provides, collect, actions: { restart: { on: ['app', 'part'], run() {} } } });
  expect(checkPlugin(both)).toEqual([]);
  expect(
    toEntry(both, { from: 'own', version: '1.0.0' }).actions.map(({ id, on, name, permission }) => [
      id,
      on,
      name,
      permission,
    ]),
  ).toEqual([
    ['restart', 'app', 'Restart', 'restart'],
    ['restart', 'part', 'Restart', 'restart'],
  ]);
  const halfUsual = change({ provides, collect, actions: { remove: { on: ['app', 'part'], run() {} } } });
  expect(errors(checkPlugin(halfUsual))).toContain('actions.remove: The action has no name for App');
  const twice = change({ provides, collect, actions: { restart: { on: ['app', 'app', 'light'], run() {} } } });
  expect(errors(checkPlugin(twice))).toEqual(
    expect.arrayContaining(['actions.restart: A kind is named twice', 'actions.restart: "light" is not in provides']),
  );
});

test('a condition only counts for the kinds that know it', () => {
  const provides = { app, machine };
  const collect = { apps: { every: '30s', run() {} } };
  const actions = { start: { on: ['app', 'machine'], when: { state: ['stopped', 'down'], version: ['1'] }, run() {} } };
  const plugin = change({ provides, collect, actions });
  expect(checkPlugin(plugin)).toEqual([]);
  expect(toEntry(plugin, { from: 'own', version: '1.0.0' }).actions.map(({ on, when }) => [on, when])).toEqual([
    ['app', { state: ['stopped', 'down'], version: ['1'] }],
    ['machine', { state: ['stopped'] }],
  ]);
  const wrong = change({ provides, collect, actions: { start: { ...actions.start, when: { state: ['broken'] } } } });
  expect(errors(checkPlugin(wrong))).toContain('actions.start.when: "broken" is not a value of state');
});

test('warns about rights that are wider than usual', () => {
  const actions = {
    remove: {
      name: 'Delete data',
      on: 'app',
      permission: 'delete',
      rule: 'allow',
      confirm: 'Delete data of {name}?',
      run() {},
    },
  };
  expect(checkPlugin(change({ actions })).map(({ level, text }) => [level, text])).toEqual([
    ['warn', '"delete" is allowed without a question'],
  ]);
});

test('the shared kinds follow the rules for kinds', () => {
  const report = new Report();
  const ids = Object.keys(standardKinds);
  for (const kind of Object.values(standardKinds)) checkKind(report, { ...kind, id: `${kind.id}Copy` } as never, ids);
  expect(errors(report.problems)).toEqual([]);
});

test('checks items against their kind', () => {
  const mini = { id: 'mini', name: 'Mini', state: 'online', type: 'physical', cpu: 12, memoryUsed: 1, memorySize: 2 };
  expect(checkItems(machine, [mini])).toEqual([]);
  const list = checkItems(machine, [
    { ...mini, state: 'up', cpu: 120, bootedAt: 1_790_000_000, speed: 1 },
    mini,
    { id: 'pi', name: 'Pi' },
  ]);
  const said = list.map(({ where, text }) => `${where}: ${text}`);
  expect(said).toContain('machine.mini.cpu: The value is 120, above 100');
  expect(said).toContain(
    'machine.mini.bootedAt: The value is 1790000000, which looks like seconds. Times are milliseconds',
  );
  expect(said).toContain('machine.mini.speed: This field does not exist and is dropped');
  expect(said).toContain('machine.mini: Two items have this id');
  expect(said).toContain('machine.pi.type: The value is missing');
  expect(said.find((text) => text.startsWith('machine.mini.state'))).toContain(
    'is "up". Use one of online, starting, stopped, offline',
  );
  expect(checkItems(machine, [{ id: 'pi', cpu: 3 }], { details: true })).toEqual([]);
});

test('a kind of a plugin needs its own fields', () => {
  const kind = defineKind({
    id: 'pump',
    name: 'Pump',
    plural: 'Pumps',
    what: 'A pump',
    icon: 'fan',
    group: 'Home',
    fields: { name: text() },
  });
  const plugin = change({ provides: { pump: kind }, actions: {} });
  expect(errors(checkPlugin(plugin))).toContain('provides.pump.name: Every item already has "name"');
});

test('checks the permission of a kind', () => {
  const kind = { ...standardKinds.app, id: 'pump', permission: ['logs', 'nothing'], private: true };
  const report = new Report();
  checkKind(report, kind as never, Object.keys(standardKinds));
  const found = errors(report.problems);
  expect(found).toContain('provides.pump.permission: There is no permission "nothing"');
  expect(found).toContain('provides.pump.private: A kind has no "private"');
  expect(found.some((text) => text.includes('"logs"'))).toBe(false);
});

test('reads recipes as the site does', () => {
  const widget = { id: 'one', what: 'Open alerts', title: 'Alerts', shows: ['number'], size: 'small' };
  const check = (patch: object) =>
    checkPlugin(change({ widgets: [{ ...widget, ...patch }] })).map(({ level, text }) => `${level} ${text}`);
  expect(check({ reads: 'app.count' })).toEqual([]);
  expect(check({ reads: 'app.memory.share', filter: 'state is running and memory > 1 GB' })).toEqual([]);
  expect(check({ reads: 'app.memory.speed' })[0]).toContain('"speed" does not work with app.memory');
  expect(check({ reads: 'app.count', filter: 'state is broken' })[0]).toContain(
    'error The filter is wrong. "broken" is not a state',
  );
  expect(check({ reads: 'issue.count' })).toEqual([
    'warn issue.count reads the field count of Issue, not the number of issues',
  ]);
});
