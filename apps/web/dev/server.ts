import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Board, Boot, Issue, Me, PluginState, Series, Settings, Task } from '@labstead/protocol';
import { calls as contract } from '@labstead/protocol';
import { standardKinds } from '@labstead/sdk';
import { type Caller, createAccess, Refused } from './access.ts';
import { createApps } from './apps.ts';
import { createAssistant } from './assistant.ts';
import { createCare, furnish, trendAt } from './care.ts';
import { catalogOf, connectionsOf, statesOf } from './catalog.ts';
import { createFile } from './file.ts';
import { addGit, createGit, gitKinds } from './git.ts';
import { type Home, homes } from './homes.ts';
import { clients as askers, domains, houseKinds, houseMoves } from './house.ts';
import { logsOf } from './logs.ts';
import { wave } from './noise.ts';
import { morePlugins } from './plugins.ts';
import { createSetup } from './setup.ts';
import { shell } from './shell.ts';
import { accept } from './socket.ts';
import { createStore } from './store.ts';
import { createTaskLog } from './task-log.ts';
import { createUpdates } from './updates.ts';

const { values: options } = parseArgs({
  options: {
    home: { type: 'string', default: 'docker' },
    port: { type: 'string', default: '7456' },
    state: { type: 'string', default: 'ready' },
    delay: { type: 'string', default: '0' },
    still: { type: 'boolean', default: false },
    may: { type: 'string', default: 'all' },
    empty: { type: 'boolean', default: false },
    save: { type: 'string', default: 'direct' },
    many: { type: 'string', default: '0' },
    sockets: { type: 'string', default: 'open' },
    base: { type: 'string', default: '' },
    updates: { type: 'string', default: 'some' },
    pace: { type: 'string', default: '1' },
    lines: { type: 'string', default: '0' },
    plugins: { type: 'string', default: 'few' },
    lab: { type: 'string', default: 'found' },
    code: { type: 'boolean', default: false },
  },
});
const taskLog = createTaskLog();
const TICK = 2000;
const PULSE = 20_000;
const DAY = 86_400_000;
const files = fileURLToPath(new URL(`../${process.env.DIST ?? 'out'}`, import.meta.url));
const logos = fileURLToPath(new URL('../public/logos', import.meta.url));
const ownLogos = fileURLToPath(new URL('./logos', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain',
};

type Entry = { id: string } & Record<string, unknown>;
const begun = Date.now();
const home: Home = homes[options.home === 'cluster' || options.home === 'big' ? 'cluster' : 'docker'](begun);
furnish(home, options.home, begun);
addGit(home, options.home, begun);
for (let i = 0; i < Number(options.many); i++) {
  const from = home.items.app![i % 19]!;
  home.items.app!.push({
    ...from,
    id: `${from.id}-${i}`,
    name: `${from.name} ${i + 2}`,
    state: i % 23 === 5 ? 'stopped' : 'running',
  });
}
const starting = ['claim', 'setup'].includes(options.state);
const catalog = catalogOf(home);
if (starting || options.plugins === 'many') {
  const more = new Set(morePlugins.map(({ id }) => id));
  catalog.splice(0, catalog.length, ...catalog.filter(({ id }) => !more.has(id)), ...morePlugins);
}
let stage = starting ? options.state : 'ready';
const lists = new Map<string, Map<string, Entry>>();
const list = (topic: string) => {
  const known = lists.get(topic) ?? new Map<string, Entry>();
  lists.set(topic, known);
  return known;
};
const source = (kind: string) => (kind === 'job' ? 'jobs' : (gitKinds[kind] ?? home.platform));
if (!options.empty)
  for (const [kind, items] of Object.entries(home.items))
    for (const item of items)
      list(`items:${kind}`).set(item.id, {
        ...item,
        kind,
        from: [{ plugin: source(kind), connection: `${source(kind)}-1`, id: item.id }],
        seen: begun,
      });
if (!options.empty)
  for (const issue of home.issues)
    list('issues').set(issue.id, { ...issue, ended: null, muted: false } satisfies Issue as unknown as Entry);
for (const board of options.empty ? [] : home.boards) list('boards').set(board.id, board as unknown as Entry);
for (const state of statesOf(catalog)) list('plugins').set(state.id, state as unknown as Entry);
for (const connection of connectionsOf(catalog, begun))
  list('connections').set(connection.id, connection as unknown as Entry);
for (const topic of ['tasks', 'mutes', 'made', 'reports', 'names', 'waiting', 'talks']) list(topic);

const settings: Settings = {
  name: home.name,
  units: { temperature: 'celsius', clock: 24, currency: '€', energyPrice: 0.26, timeZone: 'Europe/Amsterdam' },
  look: { accent: '#a8c8ff', ground: 'glow', health: true, size: 100, corners: 'round', motion: true },
  save: options.save as Settings['save'],
  assistant: { on: true, model: null, fast: null, mode: 'ask', investigate: false, budget: null },
  metrics: false,
  icons: true,
  limits: {},
  alerts: { jobs: true, updates: true, muted: null, channels: [], quiet: null },
};
const access = createAccess({
  owner: home.owner,
  now: begun,
  settings,
  apps: (home.items.app ?? []).map(({ id }) => id),
  tellMe: () => tell('me'),
  saveMode(mode) {
    Object.assign(settings.assistant, { mode });
    tell('settings');
  },
});
const OWNER = 'alex';
const unread = ({ cpu: _, memoryUsed: __, diskUsed: ___, temperature: ____, ...entry }: Entry): Entry => entry;
const extra = ['machines', 'system', 'sonarr', 'proxmox', 'telegram', 'claude', 'pool-heater'];
let starts = () => {};
const me: Me = access.meOf(OWNER);
const nothing = Object.fromEntries(
  Object.keys(me.can).map((permission) => [permission, ['status', 'logs'].includes(permission) ? 'allow' : 'block']),
) as Me['can'];
const docs: Record<string, (who: string) => unknown> = {
  settings: () => settings,
  me: (who) => (options.may === 'none' ? { ...access.meOf(who), can: nothing } : access.meOf(who)),
  kinds: () =>
    Object.keys(standardKinds).map((id) => ({
      id,
      state:
        lists.get(`items:${id}`)?.size ||
        (options.home === 'house-none' && (houseKinds as readonly string[]).includes(id))
          ? 'ready'
          : id === 'adblock'
            ? 'waiting'
            : 'none',
      count: lists.get(`items:${id}`)?.size ?? 0,
    })),
  discovery: () => ({ busy: false, at: begun, platforms: [], found: [], imports: [] }),
};

interface Client {
  answer: ServerResponse;
  who: string;
  session: string;
  topics: Set<string>;
}
const clients = new Map<string, Client>();
let adding: string | undefined;
const write = (client: Client, message: unknown) => client.answer.write(`data: ${JSON.stringify(message)}\n\n`);
function put(topic: string, entries: Entry[], gone: string[] = []) {
  for (const entry of entries) list(topic).set(entry.id, entry);
  for (const id of gone) list(topic).delete(id);
  for (const client of clients.values()) if (client.topics.has(topic)) write(client, { topic, set: entries, gone });
}
function tell(topic: string) {
  for (const client of clients.values())
    if (client.topics.has(topic)) write(client, { topic, doc: docs[topic]!(client.who) });
}
function send(client: Client, topic: string) {
  if (docs[topic]) write(client, { topic, doc: docs[topic](client.who) });
  else write(client, { topic, reset: true, set: [...(lists.get(topic)?.values() ?? [])] });
}

const shapes: Record<string, [swing: number, bump: number]> = {
  'machine cpu': [0.5, 1.8],
  'machine memoryUsed': [0.02, 0.04],
  'machine diskUsed': [0.002, 0],
  'machine temperature': [0.05, 0.08],
  'app cpu': [0.7, 2.2],
  'app memory': [0.04, 0.1],
  'check responseTime': [0.5, 1.4],
  'internet latency': [0.5, 1.7],
  'internet download': [0.8, 6.4],
  'internet upload': [0.6, 1.4],
};
const bases = new Map<string, number>();
const baseOf = (kind: string, id: string, field: string) => {
  const key = `${kind} ${id} ${field}`;
  if (!bases.has(key)) bases.set(key, Number(lists.get(`items:${kind}`)?.get(id)?.[field] ?? 0));
  return bases.get(key)!;
};
const valueAt = (kind: string, id: string, field: string, time: number) => {
  const trend = trendAt(kind, id, field, baseOf(kind, id, field), time);
  if (trend !== undefined) return trend;
  const [swing, bump] = shapes[`${kind} ${field}`] ?? [0.1, 0.1];
  return wave(`${kind} ${id} ${field}`, time, baseOf(kind, id, field), swing, bump);
};
function readUp(id: string, from: number, to: number, points: number): Series['points'] {
  const check = lists.get('items:check')?.get(id);
  const step = (to - from) / points;
  return Array.from({ length: points }, (_, i) => {
    const time = from + (i + 0.5) * step;
    const back = Math.floor((to - time) / DAY);
    const out = home.outages[id]?.find(([day]) => day === back);
    return [time, time < Number(check?.createdAt ?? 0) ? null : (out?.[1] ?? 100)];
  });
}
function series(of: { kind: string; id: string; field: string }[], from: number, to: number, points: number): Series[] {
  const step = Math.max((to - from) / Math.max(1, points - 1), 5000);
  const first = Math.ceil(from / step) * step;
  return of.map(({ kind, id, field }) => ({
    kind,
    id,
    field,
    step,
    points:
      field === 'up'
        ? readUp(id, from, to, points)
        : Array.from({ length: Math.floor((to - first) / step) + 1 }, (_, i) => [
            first + i * step,
            valueAt(kind, id, field, first + i * step),
          ]),
  }));
}
function tick() {
  const now = Math.floor(Date.now() / TICK) * TICK;
  const move = (kind: string, fields: string[], every: number) => {
    const moved = [...(lists.get(`items:${kind}`)?.values() ?? [])].flatMap((item, i) => {
      if ((Math.round(now / TICK) + i) % every || item.state === 'down' || item.state === 'offline') return [];
      const next = {
        ...item,
        seen: now,
        ...Object.fromEntries(
          fields
            .filter((field) => item[field] !== undefined)
            .map((field) => [field, valueAt(kind, item.id, field, now)]),
        ),
      } as Entry;
      if (Array.isArray(item.perThread))
        next.perThread = item.perThread.map((_, n) => ({
          cpu: Math.min(100, wave(`${item.id} thread ${n}`, now, Number(next.cpu), 1.4, 2)),
        }));
      return [next];
    });
    if (moved.length) put(`items:${kind}`, moved);
  };
  move('machine', ['cpu', 'memoryUsed', 'temperature'], 1);
  move('app', ['cpu', 'memory'], 3);
  move('internet', ['latency', 'download', 'upload'], 1);
  for (const [kind, fields, every] of houseMoves) move(kind, fields, every);
}

let count = 0;
function work(
  what: string,
  action: string,
  on: Entry | undefined,
  steps: string[],
  end: () => void,
  kind: Task['kind'] = 'action',
  result?: () => unknown,
): Task {
  const task: Task = {
    id: `task-${++count}`,
    what,
    kind,
    action,
    ...(on && { on: { kind: String(on.kind), id: on.id, name: String(on.name) } }),
    by: { id: me.id, name: me.name, kind: 'user' },
    state: 'busy',
    steps: [{ text: steps[0]!, time: Date.now(), state: 'busy' }],
    done: null,
    started: Date.now(),
    ended: null,
  };
  const told = () => {
    const log = taskLog.about(task.id);
    return log ? { log } : {};
  };
  put('tasks', [task as unknown as Entry]);
  steps.forEach((text, i) => {
    setTimeout(
      () => {
        const last = i === steps.length - 1;
        if (last) end();
        const next: Task = {
          ...task,
          ...told(),
          state: last ? 'done' : 'busy',
          ended: last ? Date.now() : null,
          steps: steps
            .slice(0, last ? i + 1 : i + 2)
            .map((one, n) => ({ text: one, time: Date.now(), state: last || n <= i ? 'done' : 'busy' })),
        };
        if (last && result) next.result = result();
        put('tasks', [next as unknown as Entry]);
      },
      1300 * (i + 1),
    );
  });
  return task;
}
const calls: Record<string, (input: any, who: Caller) => unknown> = {
  'boards.save': (board: Board) => (put('boards', [board as unknown as Entry]), board),
  'boards.remove': ({ id }) => void put('boards', [], [id]),
  'boards.ready': () => home.boards,
  'settings.save'(patch) {
    for (const [key, value] of Object.entries(patch))
      Object.assign(settings, {
        [key]:
          value && typeof value === 'object' && !Array.isArray(value) ? { ...(settings as any)[key], ...value } : value,
      });
    tell('settings');
    return settings;
  },
  'series.read': ({ of, from, to = Date.now(), points = 140 }) => series(of, from, to, points),
  'actions.run'({ action, kind, id }) {
    const item = kind ? lists.get(`items:${kind}`)?.get(id) : undefined;
    if (kind && !item) throw new Refused(404, 'Not found');
    const set = (next: object) => item && put(`items:${kind}`, [{ ...lists.get(`items:${kind}`)!.get(id)!, ...next }]);
    if (action === 'restart') set({ state: 'starting' });
    return work(`${action} ${item?.name ?? ''}`, action, item, ['Stopping…', 'Starting…'], () => {
      if (action === 'stop') set({ state: 'stopped', since: Date.now() });
      if (action === 'start' || action === 'restart')
        set({ state: 'running', since: Date.now(), problem: undefined, ready: 1 });
      if (action === 'run') set({ state: 'succeeded', lastAt: Date.now(), problem: undefined });
      put(
        'issues',
        [],
        [...list('issues').values()].filter((issue) => issue.on === id && issue.fix).map((issue) => issue.id),
      );
    });
  },
};

const assistant = createAssistant(
  { list, put, run: (action, kind, id) => calls['actions.run']!({ action, kind, id }, { id: OWNER, host: '' }) },
  options.still ? 0.3 : 1,
);
Object.assign(calls, assistant.calls);
if (!options.empty) assistant.reports();

let allowed = options.state !== 'address';
Object.assign(calls, access.calls);
const dropGone = () => {
  for (const client of clients.values()) if (!access.exists(client.who)) client.answer.end();
};
for (const name of ['access.save', 'access.remove'] as const)
  calls[name] = (input, who) => {
    const answer = access.calls[name](input, who);
    dropGone();
    return answer;
  };
Object.assign(
  calls,
  createFile(
    () => settings,
    (patch) => void calls['settings.save']!(patch, { id: OWNER, host: '' }),
  ),
);
calls['access.address'] = (input) => {
  access.calls['access.address'](input);
  allowed = true;
};
calls['items.name'] = ({ kind, id, name, logo }) => {
  const key = `${kind}/${id}`;
  const own = { ...list('names').get(key), id: key } as Entry;
  const item = itemOf(kind, id);
  first.set(key, first.get(key) ?? { name: item.name, logo: item.logo });
  const before = first.get(key)!;
  if (name !== undefined) own.name = name || undefined;
  if (logo !== undefined) own.logo = logo || undefined;
  put('names', own.name || own.logo ? [own] : [], own.name || own.logo ? [] : [key]);
  put(`items:${kind}`, [{ ...item, name: own.name ?? before.name, logo: own.logo ?? before.logo }]);
};
calls['items.hide'] = ({ kind, id, hidden }) => {
  const key = `${kind}/${id}`;
  if (hidden) {
    hiddenItems.set(key, itemOf(kind, id));
    put('names', [{ ...list('names').get(key), id: key, hidden: true }]);
    return put(`items:${kind}`, [], [id]);
  }
  put('names', [], [key]);
  put(`items:${kind}`, [hiddenItems.get(key)!]);
};
calls['alerts.test'] = ({ channel }) =>
  channel === 'push' ? { ok: false, fault: 'Notifications are not enabled on any device' } : { ok: true };
calls['push.add'] = () => undefined;
calls['push.remove'] = () => undefined;
calls['login.provider'] = (_, { host }) => ({ link: `http://${host}/?error=no_account` });
const first = new Map<string, { name: unknown; logo: unknown }>();
const hiddenItems = new Map<string, Entry>();
const itemOf = (kind: string, id: string) => {
  const found = lists.get(`items:${kind}`)?.get(id);
  if (!found) throw new Refused(404, 'Not found');
  return found;
};
Object.assign(
  calls,
  createApps({
    platform: home.platform,
    app: (id) => itemOf('app', id),
    machines: () => [...list('items:machine').values()],
    work,
    way: () => settings.save,
    peak: (id) => baseOf('app', id, 'memory') * (id === 'immich' ? 0.89 : 1.2),
  }),
  createStore({
    has: (id) => Boolean(lists.get('items:app')?.has(id)),
    targets: () =>
      home.platform === 'docker'
        ? [...list('items:machine').values()].map(({ id, name }) => ({ id, name: String(name) }))
        : [{ id: 'cluster', name: 'Cluster' }],
    plugin: home.platform,
    install: (app) =>
      work(
        `Install ${app.name}`,
        'install',
        { id: app.id, kind: 'app', name: app.name },
        ['Writing files…', 'Downloading image…', 'Starting…'],
        () =>
          put('items:app', [
            {
              id: app.id,
              kind: 'app',
              name: app.name,
              logo: app.logo,
              category: app.group,
              about: app.what,
              state: 'running',
              since: Date.now(),
              cpu: 0.01,
              memory: app.memory * 1024 ** 2,
              machines: ['mini'],
              from: [{ plugin: home.platform, connection: `${home.platform}-1`, id: app.id }],
              seen: Date.now(),
            },
          ]),
        'install',
      ),
  }),
);
calls['boards.order'] = ({ ids }: { ids: string[] }) => {
  for (const [order, id] of ids.entries()) {
    const page = list('boards').get(id);
    if (page) put('boards', [{ ...page, order }]);
  }
};
calls['questions.ask'] = ({ question }: { question: string }) =>
  question === 'domains' ? domains : question === 'clients' ? askers : [];
const care = createCare({ name: options.home, now: begun, list, put, tell, work, before: { ...calls } as never });
Object.assign(calls, care.calls);
Object.assign(docs, care.docs);
calls['alerts.mute'] = ({ id, until }: { id: string | null; until: number | null }, who) => {
  if (id === null) return calls['settings.save']!({ alerts: { muted: until } }, { id: OWNER, host: '' });
  const issue = list('issues').get(id);
  if (issue) put('issues', [{ ...issue, muted: until !== null }]);
  else care.calls['alerts.mute']!({ id, until }, who);
};
const pastOf = (title: string, hours: number, minutes: number, more: Partial<Issue> = {}) => ({
  id: `past-${title}`,
  rule: 'past',
  tone: 'bad',
  title,
  since: begun - hours * 3_600_000 - minutes * 60_000,
  ended: begun - hours * 3_600_000,
  muted: false,
  ...more,
});
calls['issues.past'] = (input, who) =>
  options.empty || input.kind || input.app
    ? care.calls['issues.past']!(input, who)
    : [
        pastOf('Forgejo is down', 3, 12, { kind: 'app', on: 'forgejo', app: 'forgejo' }),
        pastOf('Media scan failed', 20, 190, { kind: 'job', on: 'media-scan' }),
        pastOf('Nextcloud is down', 26, 4, { kind: 'app', on: 'nextcloud', app: 'nextcloud' }),
        pastOf('Internet is offline', 49, 31),
        pastOf('Temperature of NAS', 75, 240, { kind: 'machine', on: 'nas', tone: 'look' }),
      ].filter((issue) => begun - issue.ended! < input.days * DAY);
Object.assign(calls, { 'tasks.log': taskLog.read });
const updates = createUpdates({
  taskLog,
  long: Number(options.lines),
  home: options.home,
  count: options.empty ? 'none' : options.updates,
  now: begun,
  pace: Number(options.pace),
  list,
  put,
  tell,
  work,
  refuse: (status, text) => new Refused(status, text),
  before: { ...calls } as never,
});
Object.assign(calls, updates.calls);
Object.assign(docs, updates.docs);
Object.assign(calls, createGit({ list, put, work, before: { ...calls } as never }));
if (starting || options.plugins === 'many') {
  const hidden = starting ? [...lists].map(([topic, entries]) => [topic, [...entries.values()]] as const) : [];
  for (const [topic] of hidden) list(topic).clear();
  const setup = createSetup({
    catalog,
    lab: options.lab,
    fresh: starting,
    list,
    put,
    tell,
    refuse: (status, text, fields) => new Refused(status, text, status === 409 ? 'exists' : 'refused', fields),
    appear() {
      for (const [topic, entries] of hidden)
        if (topic.startsWith('items:') || topic === 'issues')
          put(topic, topic === 'items:machine' && options.lab === 'bare' ? entries.map(unread) : [...entries]);
      tell('kinds');
    },
    measure: () => put('items:machine', [...(hidden.find(([topic]) => topic === 'items:machine')?.[1] ?? [])]),
    finish(pages) {
      const wanted = new Set(pages ?? ['home']);
      for (const board of home.boards.filter(({ id }, i) => i === 0 || wanted.has(id)))
        put('boards', [board as unknown as Entry]);
      stage = 'ready';
    },
  });
  if (starting) Object.assign(calls, setup.calls);
  else Object.assign(calls, { ...setup.calls, ...updates.calls });
  Object.assign(docs, setup.docs);
  const on = new Set(starting ? [home.platform, 'jobs'] : [...catalogOf(home).map(({ id }) => id), ...extra]);
  for (const state of setup.states(on)) list('plugins').set(state.id, state as unknown as Entry);
  for (const { id } of morePlugins) list('connections').delete(`${id}-1`);
  for (const link of setup.links()) list('connections').set(link.id, link as unknown as Entry);
  starts = setup.begin;
}

function streamLogs(request: IncomingMessage, answer: ServerResponse, query: URLSearchParams) {
  const id = query.get('id') ?? '';
  const kind = query.get('kind') ?? 'app';
  const item = itemOf(kind, id);
  const parts =
    kind === 'app' ? [...list('items:part').values()].filter((part) => part.app === id).map((part) => part.id) : [id];
  const down = item.state === 'down';
  const read = (since: number, until: number) =>
    logsOf(id, parts, down, {
      since,
      until,
      lines: Number(query.get('lines') ?? 500),
      search: query.get('search') ?? undefined,
    });
  answer.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const say = (data: unknown, event = '') =>
    answer.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
  const until = Number(query.get('until') ?? Date.now());
  say({ rows: read(Number(query.get('since') ?? until - DAY), until) });
  if (query.get('follow') !== '1') {
    say({}, 'end');
    return answer.end();
  }
  let last = until;
  const timer = setInterval(() => {
    const now = Date.now();
    const rows = read(last + 1, now);
    last = now;
    if (rows.length) say({ rows });
  }, 1000);
  request.on('close', () => clearInterval(timer));
}

const sessions = new Map<string, string>();
const opened = ['ready', 'address', 'setup'].includes(options.state);
let left = false;
const sessionOf = (request: IncomingMessage) => /session=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
const whoOf = (request: IncomingMessage) => {
  const own = sessions.get(sessionOf(request)) ?? (opened && !left ? OWNER : undefined);
  return own && access.exists(own) ? own : undefined;
};
const signIn = (id: string) => {
  const session = randomUUID();
  sessions.set(session, id);
  return { 'set-cookie': `session=${session}; Path=/; HttpOnly; SameSite=Lax` };
};
const bootOf = (request: IncomingMessage): Boot => {
  const passkeys = access.passkeys(String(request.headers['x-forwarded-host'] ?? request.headers.host ?? ''));
  const place = { secure: passkeys, passkeys, base: options.base, kept: true };
  const look = { name: settings.name, accent: settings.look.accent, ground: settings.look.ground };
  const who = whoOf(request);
  if (stage === 'claim')
    return { ...place, state: 'claim', code: options.code, log: options.code ? 'docker logs labstead' : null, look };
  if (!who)
    return {
      ...place,
      state: 'login',
      look,
      ways: passkeys ? ['passkey', 'password'] : ['password'],
      provider: access.provider() ?? (options.state === 'provider' ? 'Pocket ID' : null),
    };
  if (!allowed) return { ...place, state: 'address', look, host: 'lab.example.com', me: access.meOf(who) };
  return {
    ...place,
    state: stage === 'setup' ? 'setup' : 'ready',
    look,
    me: access.meOf(who),
    site: 'home',
    sites: [{ id: 'home', name: settings.name, online: true }],
    settings,
    boards: [...list('boards').values()] as unknown as Board[],
    catalog,
    actions: [],
    plugins: [...list('plugins').values()] as unknown as PluginState[],
    version: '0.1.0',
    build: 'dev',
    demo: false,
    push: 'BNbxGYNMhEIi9zrneh7mqV4oUanjLUK3m-mYZBc62frMKrEoMk88r3Lk596T0ck9xlT-aok0fO1KXBLV4-XqxYM',
  };
};

async function bodyOf(request: IncomingMessage) {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {};
}
const json = (answer: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) =>
  answer
    .writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers })
    .end(body === undefined ? 'null' : JSON.stringify(body));
const EMPTY = '<script id="boot" type="application/json">null</script>';
async function serve(path: string, request: IncomingMessage, answer: ServerResponse) {
  const logo = path.startsWith('/logos/');
  const name = logo
    ? `${decodeURIComponent(path.slice(7))}.svg`
    : path === '/' || path === '/agent'
      ? 'index.html'
      : path.slice(1);
  const file = join(logo ? logos : files, normalize(`/${name}`));
  const data =
    (logo && (await readFile(join(ownLogos, normalize(`/${name}`))).catch(() => null))) ||
    (await readFile(file).catch(() => null));
  if (!data) return json(answer, 404, { code: 'missing', message: 'Not found' });
  const headers: Record<string, string> = {
    'content-type': types[extname(file)] ?? 'application/octet-stream',
    'cache-control': path.startsWith('/_next/static/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (!file.endsWith('index.html')) return answer.writeHead(200, headers).end(data);
  const boot = JSON.stringify(bootOf(request)).replaceAll('<', '\\u003c');
  const page = options.base ? data.toString().replaceAll('/_next/', `${options.base}/_next/`) : data.toString();
  const hashes = [...page.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, text]) => `'sha256-${createHash('sha256').update(text!).digest('base64')}'`,
  );
  headers['content-security-policy'] =
    `default-src 'self'; script-src 'self' ${hashes.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`;
  answer.writeHead(200, headers).end(page.replace(EMPTY, () => EMPTY.replace('null', () => boot)));
}

const server = createServer(async (request, answer) => {
  if (options.base && request.url?.startsWith(options.base))
    request.url = request.url.slice(options.base.length) || '/';
  const { pathname: path, searchParams } = new URL(request.url ?? '/', 'http://localhost');
  const host = String(request.headers['x-forwarded-host'] ?? request.headers.host ?? '');
  try {
    if (Number(options.delay)) await new Promise((done) => setTimeout(done, Number(options.delay)));
    if (path === '/api/boot') return json(answer, 200, bootOf(request));
    if (path === '/api/call/login.enter') {
      const { name, password } = await bodyOf(request);
      return json(answer, 200, null, signIn(access.enterPassword(name, password)));
    }
    if (path === '/api/call/login.claim') {
      const { name, code } = await bodyOf(request);
      if (options.code && code !== 'setup-code') throw new Refused(403, 'This code is not correct', 'code');
      return json(answer, 200, access.claim(OWNER, name));
    }
    if (path === '/api/call/login.ticket')
      return json(answer, 200, access.readTicket((await bodyOf(request)).ticket, host));
    if (path === '/api/call/login.password') {
      const { ticket, password } = await bodyOf(request);
      const id = access.enterTicket(ticket, password);
      if (stage === 'claim') stage = 'setup';
      return json(answer, 200, null, signIn(id));
    }
    if (path === '/api/call/login.provider')
      return json(answer, 200, await calls['login.provider']!({}, { id: '', host }));
    if (path === '/api/auth/passkey/generate-authenticate-options')
      return json(answer, 200, access.passkeyOptions(host, null));
    if (path === '/api/auth/passkey/verify-authentication')
      return json(answer, 200, {}, signIn(access.enterPasskey((await bodyOf(request)).response.id)));
    if (path === '/api/auth/passkey/generate-register-options') {
      const code = searchParams.get('context');
      adding = code ?? undefined;
      const id = code ? access.ticketOwner(code) : whoOf(request)!;
      return json(answer, 200, access.passkeyOptions(host, access.meOf(id).name));
    }
    if (path === '/api/auth/passkey/verify-registration') {
      const { response, createSession } = await bodyOf(request);
      const id = access.addPasskey(whoOf(request) ?? '', response.id, createSession ? adding : undefined);
      if (stage === 'claim') stage = 'setup';
      return json(answer, 200, {}, createSession ? signIn(id) : {});
    }
    if (!path.startsWith('/api/')) return await serve(path, request, answer);
    const who = whoOf(request);
    if (!who) throw new Refused(401, 'Signed out');
    starts();
    if (path === '/api/call/login.leave') {
      const { everywhere } = await bodyOf(request);
      const own = sessionOf(request);
      for (const [session, id] of sessions) if (session === own || (everywhere && id === who)) sessions.delete(session);
      if (!own || everywhere) left = true;
      for (const client of clients.values())
        if (client.session === own || (everywhere && client.who === who)) client.answer.end();
      return json(answer, 200, null);
    }
    if (path === '/api/live' && request.method === 'GET') {
      const id = randomUUID();
      answer.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const client: Client = { answer, who, session: sessionOf(request), topics: new Set() };
      clients.set(id, client);
      request.on('close', () => clients.delete(id));
      write(client, { topic: 'hello', client: id, build: 'dev' });
      return write(client, { topic: 'pulse', time: Date.now() });
    }
    if (path.startsWith('/api/live/')) {
      const client = clients.get(path.slice(10));
      if (!client) throw new Refused(404, 'This connection is closed. Connect again');
      const { add = [], drop = [] } = await bodyOf(request);
      for (const topic of drop) client.topics.delete(topic);
      for (const topic of add) {
        client.topics.add(topic);
        send(client, topic);
      }
      return json(answer, 200, null);
    }
    if (path === '/api/logs')
      return streamLogs(request, answer, new URL(request.url ?? '', 'http://localhost').searchParams);
    if (path === '/api/terminal') throw new Refused(400, 'This address needs a websocket', 'websocket');
    if (path.startsWith('/api/chat'))
      return await assistant.answer(
        path,
        answer,
        () => bodyOf(request),
        () => settings.assistant.mode,
      );
    const name = path.replace('/api/call/', '');
    const call = calls[name];
    if (!call) throw new Refused(404, 'The test server does not know this call');
    const needs = contract[name as keyof typeof contract]?.permission ?? 'anyone';
    access.saw(who);
    const mine = access.meOf(who);
    const may =
      needs === 'owner'
        ? mine.level === 'owner'
        : needs === 'anyone' || needs === 'open' || mine.can[needs] !== 'block';
    if (!may) throw new Refused(403, `${mine.name} is not allowed to do this`, 'blocked');
    return json(answer, 200, (await call(await bodyOf(request), { id: who, host })) ?? null);
  } catch (error) {
    const status = error instanceof Refused ? error.status : 500;
    json(answer, status, {
      code: error instanceof Refused ? error.code : 'broken',
      message: (error as Error).message,
      ...(error instanceof Refused && error.fields && { fields: error.fields }),
    });
  }
});
if (!options.still) setInterval(tick, TICK);
setInterval(() => {
  for (const client of clients.values()) write(client, { topic: 'pulse', time: Date.now() });
}, PULSE);
server.on('upgrade', (request, stream) => {
  const { pathname, searchParams } = new URL(request.url ?? '', 'http://localhost');
  if (pathname !== '/api/terminal' || options.sockets === 'blocked')
    return void stream.end('HTTP/1.1 400 Bad Request\r\ncontent-length: 0\r\n\r\n');
  let heard: ReturnType<typeof shell> = () => {};
  const socket = accept(
    request,
    stream,
    (text) => heard(JSON.parse(text)),
    () => {},
  );
  heard = shell(searchParams.get('id') ?? 'app', socket.send, () => socket.close(1000, 'Closed'));
});
server.listen(Number(options.port), '127.0.0.1', () =>
  console.log(`${options.home} home on http://127.0.0.1:${options.port}`),
);
