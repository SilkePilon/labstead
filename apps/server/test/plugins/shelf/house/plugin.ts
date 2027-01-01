import { app, bytes, definePlugin, flag, machine, part, secret, text } from '@labstead/sdk';

const hang = async (): Promise<void> => {
  for (;;) {}
};

export default definePlugin({
  id: 'house',
  name: 'House',
  what: 'Apps of a made-up engine',
  about: 'Talks to a small HTTP service.',
  group: 'Cluster',
  icon: 'package',
  provides: { apps: app, hosts: machine, parts: part },
  rank: { apps: 5 },
  finds: {
    images: ['example/house'],
    port: 8080,
    unlock: [
      { field: 'key', file: '/config/house.ini', pattern: 'key=(\\w+)' },
      { field: 'key', env: 'HOUSE_KEY' },
      { field: 'key', run: 'house-cli keys add', makes: 'Creates a key in House', pattern: '^Key: (\\S+)$' },
    ],
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address' }, key: { type: 'secret', label: 'API key' } },
    headers: { 'x-key': '{key}' },
    signIn: {
      url: '{address}/authorize',
      token: '{address}/oauth/token',
      device: '{address}/oauth/device',
      client: 'house-client',
      scopes: ['read'],
    },
    test: async (lab) => {
      const { version, cannot, same } = await lab.get('/info');
      return { name: 'House one', version, cannot, same };
    },
  },
  settings: { loud: flag({ default: false }), prefix: text({ default: '', optional: true }) },
  collect: {
    apps: {
      every: '15s',
      gives: ['apps', 'hosts'],
      run: async (lab) => {
        const { apps, hosts } = await lab.get('/apps');
        return {
          apps: apps.map((one: { name: string }) => ({ ...one, name: `${lab.settings.prefix}${one.name}` })),
          hosts,
        };
      },
    },
    parts: { every: '1h', gives: ['parts'], run: async (lab) => ({ parts: await lab.get('/parts') }) },
  },
  watch: async (lab) => {
    for await (const { data } of lab.events('/events')) if (data === 'apps') lab.refresh('apps');
  },
  actions: {
    restart: {
      on: 'apps',
      run: async (lab, { item }) => {
        lab.step(`Stopping ${item.id}`, 0.5);
        await lab.post(`/apps/${item.id}/restart`);
        lab.step(`Starting ${item.id}`, 0.9);
        lab.print(`\u001b[32m${item.id}\u001b[0m started\ntoken=abcd1234`);
        return { restarted: item.id };
      },
    },
    resize: {
      name: 'Resize',
      on: 'apps',
      permission: 'change',
      when: { state: ['running'] },
      input: { memory: bytes({ min: 1000 }), note: text({ optional: true }), token: secret({ optional: true }) },
      run: async (lab, { item, input }) => lab.post(`/apps/${item.id}/resize`, input),
    },
    slow: { name: 'Slow', on: 'apps', permission: 'restart', run: (lab) => lab.sleep('1m') },
    hang: { name: 'Hang', permission: 'restart', rule: 'allow', run: async (_lab) => hang() },
    eat: {
      name: 'Eat memory',
      permission: 'restart',
      rule: 'allow',
      run: async (_lab) => {
        const kept: string[] = [];
        for (let index = 0; ; index++) kept.push(`${index}`.repeat(100_000));
      },
    },
    peek: { name: 'Peek', permission: 'restart', rule: 'allow', run: async (lab) => ({ secret: lab.secret('key') }) },
  },
  questions: {
    notes: {
      what: 'Notes of an app',
      on: 'apps',
      cache: '1m',
      input: { about: text() },
      output: { text: text() },
      run: async (lab, { item, input }) => lab.get(`/apps/${item!.id}/notes`, { query: { about: input.about } }),
    },
  },
  inspect: { on: ['part'], read: async (lab, { item }) => lab.get(`/inside/${item.id}`) },
  runner: {
    on: ['machine', 'part'],
    run: async function* (lab, { item, command }) {
      const { out, code } = await lab.post('/run', { on: item.id, command });
      yield { out };
      yield { code };
    },
  },
  terminal: {
    on: ['part'],
    open: async (_lab, { cols, rows }) => {
      let wake = () => {};
      const lines: string[] = [`${cols}x${rows}`];
      let open = true;
      const push = (line: string) => {
        lines.push(line);
        wake();
      };
      return {
        async *[Symbol.asyncIterator]() {
          while (open) {
            while (lines.length > 0) yield new TextEncoder().encode(lines.shift());
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        },
        send: async (data) => push(`echo ${typeof data === 'string' ? data : new TextDecoder().decode(data)}`),
        end: async () => {},
        resize: async (width, height) => push(`size ${width}x${height}`),
        close: () => {
          open = false;
          wake();
        },
      };
    },
  },
});
