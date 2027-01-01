import {
  address,
  app,
  count,
  type Draft,
  defineKind,
  definePlugin,
  flag,
  type Item,
  light,
  machine,
  number,
  secret,
  stream,
  text,
  volume,
} from '../src/index.ts';

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const proves = <_True extends true>() => undefined;

const queue = defineKind({
  id: 'queue',
  name: 'Queue',
  plural: 'Queues',
  what: 'Messages that wait',
  icon: 'box',
  group: 'Apps',
  facts: ['waiting'],
  fields: { waiting: count({ history: true }), oldest: text({ optional: true }) },
  actions: {
    clear: { name: 'Clear', permission: 'delete', confirm: 'Clear {name}?', input: { older: number() } },
  },
});

export const demo = definePlugin({
  id: 'demo',
  name: 'Demo',
  what: 'Shows every type at work',
  about: 'Only read by the type checker.',
  group: 'Other',
  connect: {
    fields: {
      url: text(),
      user: text({ optional: true }),
      key: secret(),
      place: address({ label: 'Address' }),
    },
    headers: { authorization: 'Bearer {key}' },
    test: async (lab) => {
      proves<Same<typeof lab.config.url, string>>();
      proves<Same<typeof lab.config.user, string | undefined>>();
      proves<Same<typeof lab.config.place, string>>();
      lab.secret('key');
      // @ts-expect-error this secret does not exist
      lab.secret('kee');
      // @ts-expect-error a secret is never part of the config
      lab.config.key;
    },
  },
  settings: { days: number({ default: 30 }), deep: flag({ optional: true }) },
  provides: { app, machine, light, volume, queue },
  collect: {
    all: {
      every: '30s',
      gives: ['app', 'queue'],
      run: async (lab) => {
        proves<Same<typeof lab.settings.days, number>>();
        proves<Same<typeof lab.settings.deep, boolean | undefined>>();
        return {
          app: [{ id: 'blog', name: 'Blog', state: 'running', memory: 2 ** 27 }],
          queue: [{ id: 'mail', name: 'Mail', waiting: 3 }],
          light: { id: 'desk', name: 'Desk', state: 'online', on: true },
        };
      },
    },
  },
  actions: {
    restart: {
      on: 'app',
      run: async (lab, { item, input }) => {
        proves<Same<typeof item, Item<typeof app>>>();
        proves<Same<typeof item.memory, number | undefined>>();
        lab.secret('key');
        // @ts-expect-error the field is called memory
        item.memry;
        // @ts-expect-error restart has no input
        input.force;
      },
    },
    set: {
      on: 'light',
      run: async (_lab, { item, input }) => {
        proves<Same<typeof item.level, number | undefined>>();
        proves<Same<typeof input.level, number | undefined>>();
        proves<Same<typeof input.on, boolean | undefined>>();
        // @ts-expect-error a light has no speed
        input.speed;
      },
    },
    expand: {
      on: 'volume',
      confirm: 'Expand {name} now?',
      run: async (_lab, { input }) => {
        proves<Same<typeof input.size, number>>();
      },
    },
    clear: {
      on: 'queue',
      run: async (_lab, { item, input }) => {
        proves<Same<typeof item.waiting, number>>();
        proves<Same<typeof input.older, number>>();
      },
    },
    start: {
      on: ['app', 'machine'],
      run: async (lab, { item, input }) => {
        proves<Same<typeof item, Item<typeof app> | Item<typeof machine>>>();
        lab.secret('key');
        // @ts-expect-error start has no input
        input.force;
        // @ts-expect-error a light is not in the list
        item.level;
      },
    },
    polish: {
      name: 'Polish',
      permission: 'change',
      on: 'machine',
      input: { twice: flag() },
      run: async (_lab, { item }) => {
        proves<Same<typeof item.threads, number | undefined>>();
      },
    },
    everything: { name: 'Clean all', permission: 'delete', run: async (lab) => lab.step('Cleaning…') },
  },
});

const base = { id: 'x', name: 'X', what: 'x', about: 'x', group: 'Other', provides: { app, stream } } as const;

definePlugin({
  ...base,
  // @ts-expect-error a stream is provided, a machine is not
  actions: { stop: { on: 'machine', run: async () => {} } },
});
definePlugin({
  ...base,
  // @ts-expect-error one of the two is not provided
  actions: { stop: { on: ['app', 'machine'], run: async () => {} } },
});
definePlugin({
  ...base,
  // @ts-expect-error stop is usual for both, but a stream cannot restart
  actions: { restart: { on: ['app', 'stream'], run: async () => {} } },
});
definePlugin({
  ...base,
  // @ts-expect-error an action that is not usual needs a name and a permission
  actions: { polish: { on: 'app', run: async () => {} } },
});
definePlugin({
  ...base,
  // @ts-expect-error this permission does not exist
  actions: { polish: { on: 'app', name: 'Polish', permission: 'polish', run: async () => {} } },
});
// @ts-expect-error the state is missing
definePlugin({ ...base, collect: { all: { every: '30s', run: async () => ({ app: [{ id: 'a', name: 'A' }] }) } } });
definePlugin({
  ...base,
  // @ts-expect-error this state does not exist
  collect: { all: { every: '30s', run: async () => ({ app: [{ id: 'a', name: 'A', state: 'up' }] }) } },
});
// @ts-expect-error a time needs a unit
definePlugin({ ...base, collect: { all: { every: '30', run: async () => {} } } });

export const good: Draft<typeof app> = { id: 'a', name: 'A', state: 'down', problem: 'Out of memory' };
// @ts-expect-error the field is called memory
export const typo: Draft<typeof app> = { id: 'a', name: 'A', state: 'running', memry: 1 };
// @ts-expect-error bytes are a number
export const words: Draft<typeof app> = { id: 'a', name: 'A', state: 'running', memory: '1 GB' };

defineKind({
  ...queue,
  // @ts-expect-error a fact has to be a field
  facts: ['size'],
});
