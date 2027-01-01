import type { Action, Item, Json } from '@labstead/sdk';
import { note, pace, restartApp, steps, wait } from './flow.ts';
import { type LightMark, lightAt, sceneList } from './house.ts';
import { isServer, nextServer, vpnServer } from './network.ts';
import { closePull, merge } from './repository.ts';
import { MINUTE, SECOND } from './time.ts';
import { workTime } from './work.ts';
import { type DemoLab, idOf, openWorld, type World } from './world.ts';

interface Call {
  lab: DemoLab;
  world: World;
  id: string;
  item: Item & Record<string, unknown>;
  input: Record<string, unknown>;
  set(key: string, value: Json, at?: number): Promise<void>;
}
type Handler = (call: Call) => Promise<Json | void>;
type Handlers = Record<string, Record<string, Handler>>;

const appIdOf = ({ item, id }: Call) => (item.kind === 'part' || item.kind === 'vpn' ? id.split('/')[0]! : id);
const specOf = (call: Call) => call.world.app(call.item.kind === 'vpn' ? call.world.home.vpn.app : appIdOf(call));
const gone: Handler = async ({ item, id, set }) => set(`gone:${item.kind}:${id}`, true);
const decide =
  (answer: 'approved' | 'declined'): Handler =>
  ({ id, set }) =>
    set(`decided:${id}`, answer);
const flag =
  (name: string, value: Json): Handler =>
  ({ id, set }) =>
    set(`${name}:${id}`, value);
const unset =
  (name: string): Handler =>
  ({ lab, world, id }) =>
    world.store.remove(lab, `${name}:${id}`);

const stopApp: Handler = async (call) => {
  const spec = specOf(call);
  call.lab.step(`Stopping ${spec.name}…`);
  await wait(call.lab, 1);
  await call.set(`stopped:${spec.id}`, true);
  await note(call.lab, call.world, spec.id, { name: `${spec.name} stopped`, type: 'stop', app: spec.id });
};
const startApp: Handler = async (call) => {
  const spec = specOf(call);
  call.lab.step(`Starting ${spec.name}…`);
  await restartApp(call.lab, call.world, spec, 2);
};
const restart: Handler = async (call) => {
  const spec = specOf(call);
  call.lab.step(`Restarting ${spec.name}…`);
  await restartApp(call.lab, call.world, spec);
};

const reboot: Handler = async ({ lab, world, id, set }) => {
  const { name } = world.machine(id);
  lab.step(`Rebooting ${name}…`);
  await world.store.remove(lab, `off:${id}`);
  await set(`reboot:${id}`, (6 * SECOND) / pace(lab));
  await note(lab, world, id, { name: `${name} rebooted`, type: 'reboot', machine: id });
  lab.refresh('live');
  await wait(lab, 6);
};
const switchOff: Handler = async ({ lab, world, id, set }) => {
  lab.step(`Shutting down ${world.machine(id).name}…`);
  await wait(lab, 2);
  await set(`off:${id}`, true);
};

const runWork: Handler = async ({ lab, world, id, set }) => {
  const seconds = Math.min(5, workTime(world, id));
  const key = `run:${id}:${Date.now()}`;
  await set(key, { took: (seconds * SECOND) / pace(lab) });
  lab.refresh('work');
  lab.step('Running…');
  await wait(lab, seconds);
};
const stopWork: Handler = async ({ world, id, set }) => {
  const [latest] = world.store.list<{ took: number }>(`run:${id}:`).sort(([, a], [, b]) => b.at - a.at);
  if (!latest || world.time > latest[1].at + latest[1].value.took) throw new Error('It is not running any more');
  await set(`run:${id}:${latest[0]}`, { took: 0, stopped: true }, latest[1].at);
};

const mute: Handler = ({ id, input, set }) => set(`mute:${id}`, typeof input.time === 'number' ? input.time : null);
const test =
  (name: string, seconds: number, key = name): Handler =>
  async ({ lab, id, set }) => {
    await steps(lab, [[name, seconds]]);
    await set(key.replace('{id}', id), true);
  };
const changeDomain =
  (allowed: boolean): Handler =>
  async ({ lab, input, set }) => {
    const domain = String(input.domain ?? '')
      .trim()
      .toLowerCase();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error(`"${domain}" is not a domain`);
    await set(`domain:${domain}`, allowed ? 'allowed' : 'blocked');
    lab.note(`${domain} is ${allowed ? 'allowed' : 'blocked'}`);
  };
const pullOf = (id: string) => id.split('#') as [repo: string, number: string];
const SYNC = 3;
const sync: Handler = async ({ lab, id, set }) => {
  await set(`sync:${id}`, (SYNC * SECOND) / pace(lab));
  lab.refresh('git');
  await steps(lab, [['Syncing…', SYNC]]);
};
const setLight = async (
  { lab, world, set }: Pick<Call, 'lab' | 'world' | 'set'>,
  id: string,
  change: Partial<LightMark>,
) => {
  const now = lightAt(world, id);
  const on = change.on ?? (change.level === undefined ? now.on : change.level > 0);
  await set(`light:${id}`, {
    on,
    ...((change.level ?? now.level) === undefined ? {} : { level: change.level || now.level || 100 }),
    ...(change.color
      ? { color: change.color }
      : change.temperature
        ? { temperature: change.temperature }
        : now.color
          ? { color: now.color }
          : now.temperature && { temperature: now.temperature }),
  });
  lab.refresh('live');
};

const handlers: Handlers = {
  start: { app: startApp, part: startApp, vpn: unsetVpn(startApp), machine: reboot },
  stop: {
    app: stopApp,
    part: stopApp,
    vpn: ({ set }) => set('vpn:stopped', true),
    job: stopWork,
    workflow: stopWork,
    stream: gone,
    agent: flag('agent', 'stopped'),
  },
  restart: { app: restart, part: restart, vpn: unsetVpn(restart) },
  remove: {
    part: async (call) => (call.world.isCluster ? restart(call) : stopApp(call)),
    volume: async (call) => {
      if (call.item.inUse) throw new Error('The volume is still in use');
      await gone(call);
    },
    unused: async (call) => {
      await steps(call.lab, [['Deleting…', 3]]);
      await gone(call);
    },
    download: gone,
    device: gone,
    post: gone,
  },
  pause: {
    check: flag('paused', true),
    adblock: ({ input, set }) => set('adblock:paused', typeof input.time === 'number' ? input.time : null),
    syncFolder: ({ id, set }) => set(`paused:sync:${id}`, true),
    download: ({ id, set }) => set(`paused:download:${id}`, true),
    printer: ({ id, set }) => set(`printer:${id}`, 'paused'),
  },
  resume: {
    check: unset('paused'),
    adblock: ({ lab, world }) => world.store.remove(lab, 'adblock:paused'),
    syncFolder: ({ lab, world, id }) => world.store.remove(lab, `paused:sync:${id}`),
    download: ({ lab, world, id }) => world.store.remove(lab, `paused:download:${id}`),
    printer: unset('printer'),
  },
  run: {
    check: async ({ lab }) => wait(lab, 1),
    job: runWork,
    workflow: runWork,
    scene: async (call) => {
      const found = sceneList.find(({ id }) => id === call.id)!;
      for (const [id, change] of Object.entries(found.lights)) await setLight(call, id, change);
      await call.set(`scene:${call.id}`, true);
    },
  },
  enable: { job: flag('enabled', true), workflow: flag('enabled', true) },
  disable: { job: flag('enabled', false), workflow: flag('enabled', false) },
  reboot: { machine: reboot },
  shutdown: { machine: switchOff },
  powerOff: { machine: switchOff },
  pauseApps: { machine: flag('closed', true) },
  allowApps: { machine: unset('closed') },
  drain: {
    machine: async ({ lab, world, id, set }) => {
      const others = world.home.machines.filter((spec) => spec.id !== id).map((spec) => spec.id);
      if (!world.isCluster) throw new Error('Apps cannot move to another Docker host');
      await set(`closed:${id}`, true);
      const moving = world.apps.filter(
        (spec) => spec.machines.includes(id) && !spec.parts?.some(({ everywhere }) => everywhere),
      );
      for (const [index, spec] of moving.entries()) {
        lab.step(`Moving ${spec.name}…`, (index / moving.length) * 100);
        await set(`machines:${spec.id}`, [
          ...new Set(spec.machines.map((machine) => (machine === id ? others[index % others.length]! : machine))),
        ]);
        await wait(lab, 0.5);
      }
    },
  },
  test: {
    disk: test('Testing the disk…', 4, 'tested:{id}'),
    ups: test('Testing the battery…', 3, 'tested:{id}'),
    internet: test('Measuring the speed…', 5, 'speedtest'),
  },
  mute: { ups: mute, issue: mute },
  unmute: { issue: unset('mute') },
  resolve: { issue: gone },
  check: { pool: async ({ lab, id, set }) => set(`check:${id}`, (5 * MINUTE) / pace(lab)) },
  stopCheck: { pool: unset('check') },
  expand: {
    volume: async ({ lab, item, id, input, set }) => {
      const size = Number(input.size);
      if (!(size > Number(item.size))) throw new Error('The new size has to be larger');
      if (!item.grows) throw new Error('This volume cannot be expanded');
      await steps(lab, [['Expanding the volume…', 3]]);
      await set(`size:${id}`, size);
    },
  },
  rebuild: { volume: async ({ lab, id, set }) => set(`rebuild:${id}`, (20 * SECOND) / pace(lab)) },
  scan: { folder: test('Scanning…', 3, 'scan:{id}') },
  sync: { syncFolder: async ({ lab }) => steps(lab, [['Syncing…', 2]]), gitops: sync },
  reconnect: {
    internet: async ({ lab }) => steps(lab, [['Connecting…', 3]]),
    device: async ({ lab }) => steps(lab, [['Connecting…', 1]]),
  },
  makePrivate: { route: flag('reach', 'private') },
  makePublic: { route: flag('reach', 'public') },
  renew: { certificate: test('Requesting a certificate…', 3, 'renew:{id}') },
  refresh: { adblock: test('Updating the lists…', 3, 'lists'), gitops: async ({ lab }) => lab.refresh('git') },
  allowDomain: { adblock: changeDomain(true) },
  blockDomain: { adblock: changeDomain(false) },
  block: { device: flag('blocked', true), guard: async ({ lab }) => wait(lab, 1) },
  disableUser: { signIn: async ({ lab }) => wait(lab, 1) },
  enableUser: { signIn: async ({ lab }) => wait(lab, 1) },
  unblock: { device: flag('blocked', false), threat: ({ id, set }) => set(`unblocked:${id}`, true) },
  extend: { device: flag('kept', true) },
  setApps: { device: ({ id, input, set }) => set(`allowed:${id}`, (input.apps ?? []) as string[]) },
  wake: { device: async ({ lab }) => wait(lab, 1) },
  accept: { download: gone, missing: gone },
  replace: { download: gone },
  search: {
    missing: async ({ lab, id, set }) => {
      await steps(lab, [['Searching…', 2]]);
      await set(`search:${id}`, true);
      lab.note('No better version found');
    },
  },
  skip: { missing: gone, release: gone },
  want: { release: flag('want', true) },
  approve: { request: decide('approved') },
  decline: { request: decide('declined') },
  publish: { post: flag('publish', true) },
  set: {
    light: (call) =>
      setLight(call, call.id, {
        on: call.input.on as boolean | undefined,
        level: call.input.level as number | undefined,
        temperature: call.input.temperature as number | undefined,
        color: call.input.color as string | undefined,
      }),
  },
  record: { camera: flag('record', true) },
  stopRecord: { camera: flag('record', false) },
  cancel: { printer: flag('printer', 'canceled'), build: flag('cancel', true) },
  merge: { pullRequest: async ({ lab, world, id }) => void (await merge(lab, world, ...pullOf(id))) },
  close: { pullRequest: ({ lab, world, id }) => closePull(lab, world, ...pullOf(id)) },
  retry: { build: flag('retry', true) },
  undo: { gitops: sync },
  answer: { agent: flag('agent', 'answered') },
  complete: { todo: flag('completed', true) },
  change: {
    vpn: async ({ lab, world, input, set }) => {
      const wanted =
        typeof input.server === 'string' && input.server !== '' ? input.server : nextServer(vpnServer(world));
      if (!isServer(wanted)) throw new Error(`There is no server ${wanted}`);
      await steps(lab, [['Connecting…', 2]]);
      await set('vpn:server', wanted);
    },
  },
};

function unsetVpn(then: Handler): Handler {
  return async (call) => {
    await call.world.store.remove(call.lab, 'vpn:stopped');
    await then(call);
  };
}

const refreshes: Record<string, string> = {
  job: 'work',
  workflow: 'work',
  issue: 'work',
  post: 'work',
  quota: 'work',
  pullRequest: 'git',
  build: 'git',
  gitops: 'git',
  agent: 'git',
  missing: 'library',
  release: 'library',
  request: 'library',
  todo: 'library',
  folder: 'storage',
  unused: 'storage',
  volume: 'storage',
  pool: 'storage',
  disk: 'storage',
  syncFolder: 'storage',
  certificate: 'storage',
};

const usual = (id: string, kinds: Record<string, Handler>): Action<DemoLab> => ({
  on: Object.keys(kinds),
  ...(id === 'start' ? { when: { state: ['stopped', 'down'] } } : {}),
  run: async (lab, { item, input }) => {
    const world = await openWorld(lab);
    const handler = kinds[item.kind];
    if (!handler) throw new Error(`This does not work for ${item.kind}`);
    const call: Call = {
      lab,
      world,
      id: idOf(lab, item),
      item,
      input: input ?? {},
      set: (key, value, at) => world.store.set(lab, key, value, at),
    };
    await handler(call);
    lab.refresh(refreshes[item.kind] ?? 'live');
  },
});

export const actions: Record<string, Action<DemoLab>> = {
  ...Object.fromEntries(Object.entries(handlers).map(([id, kinds]) => [id, usual(id, kinds)])),
  reset: {
    name: 'Reset demo',
    what: 'Removes every change that was made and starts again.',
    icon: 'undo',
    permission: 'change',
    confirm: 'Reset the demo?',
    busy: 'Resetting…',
    done: 'Reset',
    run: async (lab) => {
      const world = await openWorld(lab);
      await world.store.clear(lab);
      lab.refresh();
    },
  },
};
