import { address, choice, count, duration, flag, ref, rows, state, text, texts, time, version } from '../fields.ts';
import { defineKind } from '../kind.ts';

export const signIn = defineKind({
  id: 'signIn',
  name: 'Sign-in service',
  plural: 'Sign-in services',
  what: 'A service with the accounts of people, where they sign in for other apps',
  icon: 'finger',
  group: 'Network',
  permission: 'logs',
  state: 'state',
  facts: ['signIns', 'failures', 'users'],
  fields: {
    state: state({
      running: ['Running', 'ok'],
      degraded: ['Degraded', 'look'],
      stopped: ['Stopped', 'off'],
      down: ['Down', 'bad'],
    }),
    problem: text({ optional: true, example: 'No worker is running' }),
    version: version({ optional: true }),
    users: count({ optional: true, history: true, what: 'People who can sign in, without accounts of programs' }),
    unsafe: count({
      optional: true,
      history: true,
      of: 'users',
      better: 'low',
      label: 'Without two-step login',
    }),
    unsafeUsers: texts({
      optional: true,
      label: 'Users without two-step login',
      what: 'The first 50 names',
    }),
    signIns: count({ optional: true, history: true, counter: true, label: 'Sign-ins' }),
    failures: count({ optional: true, history: true, counter: true, better: 'low', label: 'Failed sign-ins' }),
    failedAt: time({ optional: true, label: 'Last failed sign-in' }),
    failed: rows(
      {
        at: time(),
        user: text({ optional: true, what: 'The name that was entered' }),
        address: address({ optional: true }),
        app: text({ optional: true }),
      },
      { optional: true, label: 'Last failed sign-ins', what: 'The newest 20' },
    ),
    apps: count({ optional: true, what: 'Apps that people open with this sign-in' }),
    parts: rows(
      {
        name: text({ example: 'Worker' }),
        running: flag(),
        version: version({ optional: true }),
      },
      { optional: true },
    ),
  },
  watch: {
    down: { field: 'state', is: ['down'], for: '2m', title: '{name} is down', why: '{problem}', tone: 'bad' },
    degraded: {
      field: 'state',
      is: ['degraded'],
      for: '10m',
      title: '{name} is degraded',
      why: '{problem}',
      tone: 'look',
    },
    failures: {
      field: 'failures',
      above: 20,
      title: 'Failed sign-ins on {name}',
      why: 'Last one {failedAt}',
      tone: 'look',
    },
  },
  actions: {
    disableUser: {
      name: 'Disable user',
      icon: 'lock',
      permission: 'change',
      input: { user: text({ label: 'User name' }) },
      confirm: 'Disable a user of {name}?',
      busy: 'Disabling…',
      done: 'Disabled',
    },
    enableUser: {
      name: 'Enable user',
      icon: 'check',
      permission: 'change',
      input: { user: text({ label: 'User name' }) },
      busy: 'Enabling…',
      done: 'Enabled',
    },
  },
});

export const threat = defineKind({
  id: 'threat',
  name: 'Blocked address',
  plural: 'Blocked addresses',
  what: 'An address that is blocked because it attacked or guessed passwords',
  icon: 'shield',
  group: 'Network',
  permission: 'logs',
  state: 'state',
  facts: ['reason', 'country', 'until'],
  fields: {
    state: state({ blocked: ['Blocked', 'ok'], detected: ['Detected', 'look'], released: ['Released', 'off'] }),
    reason: text({ optional: true, example: 'SSH password guessing' }),
    type: choice(
      { address: 'Address', range: 'Range', country: 'Country', network: 'Network', user: 'User', other: 'Other' },
      { optional: true },
    ),
    country: text({ optional: true, what: 'Two letters, ISO 3166', example: 'NL' }),
    network: text({ optional: true, what: 'The owner of the address', example: 'Example Hosting' }),
    since: time(),
    until: time({ optional: true, label: 'Blocked until', what: 'Left out when the block does not end' }),
    attempts: count({ optional: true, what: 'Lines in the logs that led to it' }),
    target: text({ optional: true, label: 'Attacked', what: 'The app or machine' }),
    guard: ref('guard', { optional: true, hidden: true }),
  },
  actions: {
    unblock: {
      name: 'Unblock',
      icon: 'check',
      permission: 'change',
      confirm: 'Unblock {name}?',
      busy: 'Unblocking…',
      done: 'Unblocked',
    },
  },
});

export const guard = defineKind({
  id: 'guard',
  name: 'Attack protection',
  plural: 'Attack protection',
  what: 'A program that reads logs, finds attacks and blocks the addresses they come from',
  icon: 'shield',
  group: 'Network',
  state: 'state',
  facts: ['blocked', 'alerts', 'listed'],
  fields: {
    state: state({
      running: ['Running', 'ok'],
      degraded: ['Degraded', 'look'],
      stopped: ['Stopped', 'off'],
      down: ['Down', 'bad'],
    }),
    problem: text({ optional: true, example: 'No block list is applied' }),
    version: version({ optional: true }),
    blocked: count({ optional: true, history: true, label: 'Blocked now', what: 'Addresses blocked for attacks here' }),
    listed: count({
      optional: true,
      history: true,
      label: 'On block lists',
      what: 'Addresses blocked because others reported them',
    }),
    alerts: count({ optional: true, history: true, counter: true, label: 'Attacks' }),
    parts: rows(
      {
        name: text({ example: 'Firewall' }),
        running: flag(),
        version: version({ optional: true }),
        seenAt: time({ optional: true, label: 'Last seen' }),
      },
      { optional: true, what: 'What applies the blocks, such as a firewall or a reverse proxy' },
    ),
  },
  watch: {
    down: { field: 'state', is: ['down'], for: '2m', title: '{name} is down', why: '{problem}', tone: 'bad' },
    degraded: {
      field: 'state',
      is: ['degraded'],
      for: '10m',
      title: '{name} is degraded',
      why: '{problem}',
      tone: 'look',
    },
  },
  actions: {
    block: {
      name: 'Block address',
      icon: 'lock',
      permission: 'change',
      input: {
        address: text({ label: 'Address', example: '203.0.113.7' }),
        time: duration({ optional: true, label: 'Block for', what: 'The usual time of the program when left out' }),
      },
      confirm: 'Block an address with {name}?',
      busy: 'Blocking…',
      done: 'Blocked',
    },
  },
});
