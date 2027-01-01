import { count, definePlugin, flag, type Item, type Plugin, standardKinds, text } from '@labstead/sdk';
import { actions } from './src/actions.ts';
import { apps, checks, databases, events, logErrors, parts, stats } from './src/apps.ts';
import { filesOn } from './src/files.ts';
import { reopen, restartApp } from './src/flow.ts';
import { agents, builds, changes, gitopsApps, pullRequests, repos } from './src/git.ts';
import { historyKinds, readHistory } from './src/history.ts';
import { cameras, grids, lights, printers, scenes, sensors, todos } from './src/house.ts';
import { installApp, planApp, removeApp } from './src/installing.ts';
import { follow } from './src/logs.ts';
import { disks, machines, platforms, pools, powerMeters, upses } from './src/machines.ts';
import { downloads, missings, releases, requests, streams } from './src/media.ts';
import {
  adblocks,
  certificates,
  devices,
  guards,
  internets,
  routes,
  signIns,
  threats,
  topClients,
  topDomains,
  tunnels,
  vpns,
} from './src/network.ts';
import {
  closePull,
  commit,
  commits,
  diffOf,
  findRepo,
  merge,
  propose,
  pull,
  readRepo,
  rememberPlan,
  tree,
} from './src/repository.ts';
import { describeSetup, marksOf, planSetup, readSetup } from './src/settings.ts';
import { execute } from './src/shell.ts';
import { folders, syncFolders, unusedData, volumes } from './src/storage.ts';
import { DemoTerminal } from './src/terminal.ts';
import { install, undo } from './src/updating.ts';
import { fileOf, updates } from './src/versions.ts';
import { issues, jobs, posts, quotas, sites, workflows } from './src/work.ts';
import { type DemoLab, idOf, openWorld, type World } from './src/world.ts';

const appOf = (lab: DemoLab, item: Item) => idOf(lab, item).split('/')[0]!;
const machineOf = (world: World, lab: DemoLab, item: Item) => {
  const id = idOf(lab, item);
  if (item.kind === 'machine') return id;
  const part = item.kind === 'part' ? parts(world).find((one) => one.id === id)?.machine : undefined;
  return part ?? world.app(appOf(lab, item)).machines[0]!;
};
const withWorld =
  <Result>(read: (world: World) => Result) =>
  async (lab: DemoLab) =>
    read(await openWorld(lab));

const plugin = definePlugin({
  id: 'demo',
  name: 'Demo',
  what: 'Two made-up homes',
  about: 'Shows a Docker home or a Kubernetes cluster that does not exist. Actions work and only change the demo.',
  group: 'Other',
  icon: 'home',
  provides: standardKinds,
  connect: {
    via: 'none',
    fields: {
      home: {
        type: 'choice',
        label: 'Home',
        choices: { home: 'Docker home', cluster: 'Kubernetes cluster' },
        default: 'home',
      },
    },
    test: withWorld(({ home }) => ({
      name: home.platform.name,
      version: home.platform.version,
      about: `${home.apps.length} apps on ${home.machines.length} machines`,
    })),
  },
  settings: {
    shift: {
      type: 'number',
      label: 'Clock shift',
      unit: 'hours',
      what: 'Moves the time of day, to see the evening in the morning',
      default: 0,
      min: -12,
      max: 12,
      step: 1,
    },
    speed: {
      type: 'number',
      label: 'Speed',
      what: 'How much faster actions finish',
      default: 1,
      min: 1,
      max: 100,
      step: 1,
    },
  },
  collect: {
    live: {
      every: '15s',
      gives: [
        'machine',
        'app',
        'part',
        'check',
        'database',
        'stat',
        'stream',
        'download',
        'internet',
        'route',
        'adblock',
        'device',
        'tunnel',
        'signIn',
        'guard',
        'threat',
        'vpn',
        'light',
        'sensor',
        'scene',
        'powerMeter',
        'ups',
        'camera',
        'printer',
        'site',
        'event',
        'logError',
      ],
      run: withWorld((world) => ({
        machine: machines(world),
        app: apps(world),
        part: parts(world),
        check: checks(world),
        database: databases(world),
        stat: stats(world),
        stream: streams(world),
        download: downloads(world),
        internet: internets(world),
        route: routes(world),
        adblock: adblocks(world),
        device: devices(world),
        tunnel: tunnels(world),
        signIn: signIns(world),
        guard: guards(world),
        threat: threats(world),
        vpn: vpns(world),
        light: lights(world),
        sensor: sensors(world),
        scene: scenes(world),
        powerMeter: powerMeters(world),
        ups: upses(world),
        camera: cameras(world),
        printer: printers(world),
        site: sites(world),
        event: events(world),
        logError: logErrors(world),
      })),
    },
    updates: { every: '1m', gives: ['update'], run: withWorld((world) => ({ update: updates(world) })) },
    work: {
      every: '30s',
      gives: ['job', 'workflow', 'issue', 'quota', 'post'],
      run: withWorld((world) => ({
        job: jobs(world),
        workflow: workflows(world),
        issue: issues(world),
        quota: quotas(world),
        post: posts(world),
      })),
    },
    git: {
      every: '30s',
      gives: ['repo', 'change', 'pullRequest', 'build', 'gitops', 'agent'],
      run: withWorld((world) => ({
        repo: repos(world),
        change: changes(world),
        pullRequest: pullRequests(world),
        build: builds(world),
        gitops: gitopsApps(world),
        agent: agents(world),
      })),
    },
    library: {
      every: '1m',
      gives: ['missing', 'release', 'request', 'grid', 'todo'],
      run: withWorld((world) => ({
        missing: missings(world),
        release: releases(world),
        request: requests(world),
        grid: grids(world),
        todo: todos(world),
      })),
    },
    storage: {
      every: '1m',
      gives: ['platform', 'disk', 'pool', 'volume', 'folder', 'unused', 'syncFolder', 'certificate'],
      run: withWorld((world) => ({
        platform: platforms(world),
        disk: disks(world),
        pool: pools(world),
        volume: volumes(world),
        folder: folders(world),
        unused: unusedData(world),
        syncFolder: syncFolders(world),
        certificate: certificates(world),
      })),
    },
  },
  questions: {
    domains: {
      what: 'Domains that were asked for most today',
      on: 'adblock',
      output: { domain: text(), queries: count(), blocked: flag() },
      list: true,
      cache: '1m',
      run: async (lab) => topDomains(await openWorld(lab)),
    },
    clients: {
      what: 'Devices that asked most today',
      on: 'adblock',
      output: { name: text(), ip: text(), queries: count(), blocked: count() },
      list: true,
      cache: '1m',
      run: async (lab) => topClients(await openWorld(lab)),
    },
  },
  logs: {
    on: ['app', 'part'],
    read: async function* (lab, { item, query }) {
      const id = appOf(lab, item);
      yield* follow(
        reopen(lab),
        (world) => world.apps.filter((spec) => spec.id === id),
        query,
        (milliseconds) => lab.sleep(milliseconds),
      );
    },
  },
  terminal: {
    on: ['machine', 'app', 'part'],
    open: async (lab, { item }) => {
      const machine = machineOf(await openWorld(lab), lab, item);
      return new DemoTerminal(reopen(lab), {
        machine,
        user: item.kind === 'machine' ? 'alex' : 'root',
        folder: item.kind === 'machine' ? '/home/alex' : '/',
      });
    },
  },
  runner: {
    on: ['machine'],
    run: async function* (lab, { item, command, options }) {
      const world = await openWorld(lab);
      const {
        out,
        err,
        code = 0,
      } = execute(
        world,
        { machine: idOf(lab, item), user: options.root ? 'root' : 'alex', folder: '/home/alex' },
        command,
      );
      if (out) yield { out: `${out}\n` };
      if (err) yield { err: `${err}\n` };
      yield { code };
    },
  },
  files: {
    on: ['machine', 'app', 'part'],
    read: async (lab, { item, path }) => {
      const world = await openWorld(lab);
      const file = filesOn(world, machineOf(world, lab, item))[path];
      if (!file) throw new Error(`There is no file ${path}`);
      return new TextEncoder().encode(file());
    },
    write: async (lab, { item, path, data }) => {
      const world = await openWorld(lab);
      await world.store.set(lab, `written:${machineOf(world, lab, item)}:${path}`, new TextDecoder().decode(data));
    },
  },
  setup: {
    on: ['app'],
    read: async (lab, { item }) => {
      const world = await openWorld(lab);
      return readSetup(world, world.app(appOf(lab, item)));
    },
    plan: async (lab, { item, change }) => {
      const world = await openWorld(lab);
      const spec = world.app(appOf(lab, item));
      const files = planSetup(world, spec, change);
      await rememberPlan(lab, world, spec.id, change, files);
      return { files };
    },
    apply: async (lab, { item, change }) => {
      const world = await openWorld(lab);
      const spec = world.app(appOf(lab, item));
      lab.step('Writing the file…');
      for (const [key, value] of marksOf(spec, change))
        await world.store.set(lab, key, JSON.parse(JSON.stringify(value)));
      await world.store.set(lab, `change:${spec.id}-${Date.now()}`, {
        name: describeSetup(spec, change),
        app: spec.id,
        type: 'settings',
      });
      lab.print(`Changed ${fileOf(world, spec)}`);
      lab.step(`Restarting ${spec.name}…`);
      await restartApp(lab, world, spec);
      lab.print(`Container ${spec.id} Recreated\nContainer ${spec.id} Started`);
    },
    after: async (lab, { item }) => {
      const world = await openWorld(lab);
      await restartApp(lab, world, world.app(appOf(lab, item)));
    },
    reveal: async (lab, { item, name }) => `demo-${appOf(lab, item)}-${name.toLowerCase().replaceAll('_', '-')}`,
  },
  installer: {
    on: ['machine', 'platform'],
    plan: async (lab, { machine, app }) => planApp(await openWorld(lab), app, machine && idOf(lab, machine)),
    install: async (lab, { machine, app }) => installApp(lab, await openWorld(lab), app, machine && idOf(lab, machine)),
    remove: async (lab, { item }) => removeApp(lab, await openWorld(lab), appOf(lab, item)),
  },
  updates: {
    on: ['update'],
    install: async (lab, { update }) => install(lab, idOf(lab, update)),
    undo: async (lab, { update }) => undo(lab, idOf(lab, update)),
  },
  history: {
    on: historyKinds,
    read: async (lab, { item, ...range }) =>
      readHistory(await openWorld(lab), { kind: item.kind, id: idOf(lab, item), ...range }, () => lab.sleep(0)),
  },
  git: {
    on: ['repo'],
    find: async (lab, { address }) => findRepo(await openWorld(lab), address),
    tree: async (lab, { repo, path }) => tree(await openWorld(lab), repo, path),
    read: async (lab, { repo, path, ref }) => readRepo(await openWorld(lab), repo, path, ref),
    commits: async (lab, args) => commits(await openWorld(lab), args),
    diff: async (lab, args) => diffOf(await openWorld(lab), args.commit),
    commit: async (lab, args) => commit(lab, await openWorld(lab), args),
    pulls: {
      propose: async (lab, args) => propose(lab, await openWorld(lab), args),
      pull: async (lab, { repo, id }) => pull(await openWorld(lab), repo, id),
      merge: async (lab, { repo, id }) => merge(lab, await openWorld(lab), repo, id),
      close: async (lab, { repo, id }) => closePull(lab, await openWorld(lab), repo, id),
    },
  },
});

export default { ...plugin, actions } as unknown as Plugin;
