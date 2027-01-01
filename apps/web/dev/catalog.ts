import type { ActionEntry, Connection, PluginEntry, PluginState } from '@labstead/protocol';
import { type StandardKinds, standardKinds } from '@labstead/sdk';
import { gitKinds } from './git.ts';
import type { Home } from './homes.ts';
import { clientQuestion, houseKinds, houseQuestion } from './house.ts';

const on = ['running', 'online', 'starting', 'down'];
const off = ['stopped'];
const whens: Record<string, Record<string, unknown[]>> = {
  start: { state: off },
  stop: { state: on },
  restart: { state: on },
  reboot: { state: ['online'] },
  shutdown: { state: ['online'] },
  powerOff: { state: ['online'] },
};
const usual = (kind: keyof StandardKinds): ActionEntry[] =>
  Object.entries(standardKinds[kind].actions ?? {}).map(
    ([id, action]) =>
      ({
        id,
        name: action.name,
        what: action.what,
        icon: action.icon,
        on: kind,
        when: kind === 'job' || !standardKinds[kind].state ? undefined : whens[id],
        permission: action.permission,
        rule: 'allow',
        input: action.input,
        confirm: action.confirm,
        busy: action.busy,
        done: action.done,
        strong: action.strong,
      }) as ActionEntry,
  );

const entry = (own: Partial<PluginEntry> & Pick<PluginEntry, 'id' | 'name'>): PluginEntry =>
  ({
    what: '',
    about: '',
    group: 'Other',
    version: '1.0.0',
    from: 'labstead',
    reach: [],
    sees: [],
    provides: [],
    details: [],
    kinds: [],
    abilities: {},
    connect: null,
    settings: {},
    collectors: [],
    actions: [],
    questions: [],
    alerts: [],
    widgets: [],
    pages: [],
    notifies: false,
    assistant: null,
    ...own,
  }) as PluginEntry;

export function catalogOf(home: Home): PluginEntry[] {
  const main = Object.keys(home.items).filter((kind) => !['check', 'job', ...Object.keys(gitKinds)].includes(kind));
  return [
    entry({
      id: home.platform,
      name: home.platform === 'docker' ? 'Docker' : 'Kubernetes',
      logo: home.platform,
      what: 'Containers and machines',
      group: 'Cluster',
      provides: main,
      abilities: {
        logs: ['part', 'machine'],
        terminal: ['part', 'machine'],
        setup: ['app'],
      },
      actions: [
        ...usual('app'),
        ...usual('part'),
        ...usual('machine'),
        ...usual('stream'),
        ...usual('volume'),
        ...usual('internet'),
        ...usual('ups'),
        ...usual('pool'),
        ...usual('disk'),
        ...houseKinds.filter((kind) => kind !== 'stream').flatMap(usual),
      ],
      questions: [houseQuestion, clientQuestion] as never,
      widgets: [
        {
          id: 'images',
          title: 'Apps by memory',
          what: 'Memory per app',
          reads: 'app.memory',
          shows: ['list'],
          sort: 'highest',
          size: 'medium',
        },
        {
          id: 'memory',
          title: 'Hottest machine',
          what: 'Highest temperature',
          reads: 'machine.temperature',
          shows: ['number', 'line', 'bars'],
          sort: 'highest',
          size: 'small',
        },
      ],
    }),
    entry({
      id: 'forgejo',
      name: 'Forgejo',
      logo: 'forgejo',
      what: 'Git server with builds',
      group: 'Code',
      provides: ['repo', 'change', 'pullRequest', 'build'],
      actions: [...usual('pullRequest'), ...usual('build')],
    }),
    ...(home.items.gitops
      ? [
          entry({
            id: 'argocd',
            name: 'Argo CD',
            logo: 'argo-cd',
            what: 'Apps from git',
            group: 'Code',
            provides: ['gitops'],
            actions: usual('gitops').filter(({ id }) => id !== 'undo'),
            questions: [{ id: 'differences', what: 'What differs', on: 'gitops', list: true, output: {} }] as never,
          }),
        ]
      : []),
    entry({
      id: 'jobs',
      name: 'Scheduler',
      icon: 'clock',
      what: 'Scheduled jobs',
      provides: ['job'],
      actions: usual('job'),
    }),
    entry({
      id: 'adguard',
      name: 'AdGuard Home',
      logo: 'adguard-home',
      what: 'Ad blocking',
      group: 'Network',
      provides: ['adblock'],
      connect: {
        via: 'http',
        fields: { address: { type: 'address', label: 'Address' }, password: { type: 'secret', label: 'Password' } },
        signIn: false,
        optional: false,
      },
      widgets: [
        {
          id: 'blocked',
          title: 'Blocked ads',
          what: 'Share of blocked queries',
          reads: 'adblock.blocked',
          shows: ['number', 'line'],
          size: 'medium',
        },
      ],
    }),
  ];
}
export const statesOf = (catalog: PluginEntry[]): PluginState[] =>
  catalog.map(({ id, version }) => ({
    id,
    on: true,
    version,
    rights: {},
    settings: {},
    refresh: null,
    keep: 90,
    updates: 'auto',
    alerts: true,
    memory: 0,
  }));
export const connectionsOf = (catalog: PluginEntry[], now: number): Connection[] =>
  catalog.map(
    ({ id, name, connect }) =>
      ({
        id: `${id}-1`,
        plugin: id,
        name,
        state: connect ? 'waiting' : 'connected',
        fields: {},
        filled: [],
        from: 'found',
        since: now,
        checked: now,
      }) as Connection,
  );
