import {
  bytes,
  choice,
  choices,
  count,
  duration,
  flag,
  link,
  percent,
  ref,
  refs,
  rows,
  state,
  text,
  time,
  version,
} from '../fields.ts';
import { defineKind } from '../kind.ts';
import { stop } from './actions.ts';
import { jobStates, updateStates } from './states.ts';

const runs = rows(
  {
    at: time(),
    result: choice({ succeeded: 'Succeeded', failed: 'Failed' }),
    took: duration({ optional: true }),
  },
  { optional: true, label: 'Last runs' },
);

const controls = {
  run: { name: 'Run now', icon: 'play', permission: 'jobs', busy: 'Running…', done: 'Succeeded' },
  stop: stop('jobs'),
  enable: { name: 'Enable', icon: 'check', permission: 'jobs', busy: 'Enabling…', done: 'Enabled' },
  disable: { name: 'Disable', icon: 'pause', permission: 'jobs', busy: 'Disabling…', done: 'Disabled' },
} as const;

export const issue = defineKind({
  id: 'issue',
  name: 'Issue',
  plural: 'Issues',
  what: 'An open alert of another service that belongs in Needs attention',
  icon: 'bell',
  group: 'General',
  facts: ['why', 'since'],
  fields: {
    level: choice({ look: 'Needs attention', bad: 'Outage' }),
    why: text({ optional: true }),
    since: time(),
    count: count({ optional: true }),
    mutedUntil: time({ optional: true }),
  },
  actions: {
    mute: {
      name: 'Mute',
      icon: 'mute',
      permission: 'alerts',
      input: { time: duration({ optional: true, label: 'Mute for', what: 'Until it is unmuted when left out' }) },
      busy: 'Muting…',
      done: 'Muted',
    },
    unmute: { name: 'Unmute', icon: 'bell', permission: 'alerts', busy: 'Unmuting…', done: 'Unmuted' },
    resolve: { name: 'Resolve', icon: 'check', permission: 'alerts', busy: 'Resolving…', done: 'Resolved' },
  },
});

export const event = defineKind({
  id: 'event',
  name: 'Event',
  plural: 'Events',
  what: 'Something that happened, such as a restart or an outage',
  icon: 'history',
  group: 'General',
  facts: ['at', 'reason'],
  fields: {
    at: time(),
    endedAt: time({ optional: true }),
    type: choice({
      restart: 'Restart',
      crash: 'Crash',
      outage: 'Outage',
      start: 'Start',
      stop: 'Stop',
      reboot: 'Reboot',
      maintenance: 'Maintenance',
      other: 'Other',
    }),
    reason: text({ optional: true, example: 'Out of memory' }),
    level: choice({ info: 'Information', look: 'Needs attention', bad: 'Outage' }, { optional: true }),
  },
});

export const logError = defineKind({
  id: 'logError',
  name: 'Log error',
  plural: 'Log errors',
  what: 'Identical error lines in the logs, grouped into one',
  icon: 'bug',
  group: 'General',
  permission: 'logs',
  facts: ['count', 'lastAt'],
  fields: {
    count: count({ history: true, counter: true, label: 'Times' }),
    level: choice({ warn: 'Warning', error: 'Error' }),
    firstAt: time(),
    lastAt: time(),
    sample: text({ optional: true, what: 'One complete line' }),
  },
});

export const job = defineKind({
  id: 'job',
  name: 'Job',
  plural: 'Jobs',
  what: 'A task that runs on a schedule',
  icon: 'clock',
  group: 'General',
  state: 'state',
  facts: ['nextAt', 'lastAt'],
  fields: {
    state: state(jobStates, { what: 'Running now, else the result of the last run. Scheduled when it never ran' }),
    enabled: flag(),
    every: duration({ optional: true, what: 'Time between two runs' }),
    schedule: text({ optional: true, what: 'Cron rule, when the schedule is not a fixed time', example: '0 4 * * 0' }),
    nextAt: time({ optional: true }),
    lastAt: time({ optional: true }),
    took: duration({ optional: true, label: 'Last duration' }),
    problem: text({ optional: true, example: 'Folder not mounted' }),
    waiting: count({ optional: true, history: true, better: 'low', what: 'Tasks that wait, when the job is a queue' }),
    active: count({ optional: true, label: 'In progress', what: 'Tasks that run now, when the job is a queue' }),
    failures: count({
      optional: true,
      better: 'low',
      label: 'Failed',
      what: 'Tasks that failed, when the job is a queue',
    }),
    runs,
  },
  watch: {
    failed: {
      field: 'state',
      is: ['failed'],
      limit: 'jobs',
      title: '{name} failed',
      why: '{problem}',
      tone: 'look',
      fix: 'run',
    },
  },
  actions: {
    ...controls,
  },
});

export const workflow = defineKind({
  id: 'workflow',
  name: 'Automation',
  plural: 'Automations',
  what: 'A workflow that starts when something happens',
  icon: 'flow',
  group: 'Apps',
  state: 'state',
  facts: ['lastAt', 'total'],
  fields: {
    state: state(jobStates, { what: 'Running now, else the result of the last run' }),
    enabled: flag(),
    about: text({ optional: true, example: 'Email to documents' }),
    lastAt: time({ optional: true }),
    total: count({ optional: true, history: true, counter: true, label: 'Runs' }),
    problem: text({ optional: true }),
    runs,
  },
  watch: {
    failed: {
      field: 'state',
      is: ['failed'],
      limit: 'jobs',
      title: '{name} failed',
      why: '{problem}',
      tone: 'look',
      fix: 'run',
    },
  },
  actions: {
    ...controls,
  },
});

export const update = defineKind({
  id: 'update',
  name: 'Update',
  plural: 'Updates',
  what: 'A newer version of an app, chart, package list, firmware, platform or appliance',
  icon: 'update',
  group: 'General',
  state: 'state',
  facts: ['available', 'releasedAt'],
  fields: {
    state: state(updateStates, { what: 'A plugin reports scheduled. The site decides if a review is required' }),
    type: choice({
      app: 'App',
      chart: 'Chart',
      packages: 'System packages',
      firmware: 'Firmware',
      platform: 'Platform',
      appliance: 'Appliance',
    }),
    installed: version(),
    available: version(),
    size: choice(
      {
        major: 'Major release',
        minor: 'Minor release',
        patch: 'Patch release',
        build: 'New build',
        packages: 'Packages',
      },
      { optional: true, label: 'Release type' },
    ),
    source: text({ optional: true, what: 'Image, chart repository or release channel' }),
    tracking: choice({ version: 'Version', digest: 'Image digest', channel: 'Release channel' }, { optional: true }),
    releasedAt: time({ optional: true }),
    checkedAt: time({ optional: true }),
    part: ref('part', {
      optional: true,
      label: 'Container',
      what: 'The container to update, when the app has several',
    }),
    platform: ref('platform', { optional: true }),
    machines: refs('machine', { optional: true, what: 'All machines this update is for' }),
    affects: refs('app', { optional: true, what: 'Apps that stop during the install' }),
    needs: choices(
      {
        outage: 'Caused an outage',
        build: 'No compatible build',
        git: 'Git not connected',
        breaking: 'Breaking changes',
        rights: 'Permission changes',
        sessions: 'Interrupts sessions',
        config: 'Configuration changes',
        files: 'File changes required',
        data: 'Data migration',
        retired: 'Image no longer maintained',
        oneway: 'No rollback',
        reboot: 'Reboot required',
        security: 'Security fix',
        restart: 'App restart',
      },
      { optional: true },
    ),
    checks: rows(
      {
        name: text(),
        value: text(),
        note: text({ optional: true }),
        result: choice({ ok: 'Passed', look: 'Needs review', stop: 'Blocked' }, { optional: true }),
      },
      { optional: true },
    ),
    notes: text({ optional: true, label: 'Release notes' }),
    notesLink: link({ optional: true, label: 'Release page' }),
    packages: rows(
      {
        name: text(),
        installed: version({ optional: true }),
        available: version(),
        security: flag({ optional: true }),
      },
      { optional: true },
    ),
    fixes: count({ optional: true, label: 'Security fixes' }),
    severity: choice({ low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }, { optional: true }),
    download: bytes({ optional: true, label: 'Download size' }),
    downtime: duration({ optional: true, what: 'Measured after the install, expected before it' }),
    undo: flag({ optional: true, label: 'Rollback', what: 'False when the old version cannot be put back' }),
    after: ref('update', { optional: true, label: 'Waits for', what: 'The update that has to be installed first' }),
    file: text({ optional: true, what: 'Path of the file with the version' }),
    repo: link({ optional: true, label: 'Repository' }),
    problem: text({ optional: true, what: 'Why it is blocked or failed' }),
    progress: percent({ optional: true }),
    plannedAt: time({ optional: true }),
    startedAt: time({ optional: true }),
    installedAt: time({ optional: true }),
    automatic: flag({ optional: true }),
  },
  watch: {
    review: {
      field: 'state',
      is: ['review'],
      limit: 'updates',
      title: '{name} {available}',
      why: 'Review required',
      tone: 'look',
    },
    failed: { field: 'state', is: ['failed'], title: 'Update of {name} failed', why: '{problem}', tone: 'bad' },
  },
});

export const quota = defineKind({
  id: 'quota',
  name: 'Usage limit',
  plural: 'Usage limits',
  what: 'A limit of a plan or service that fills up and starts again',
  icon: 'hourglass',
  group: 'General',
  facts: ['used', 'resetsAt'],
  fields: {
    used: percent({ history: true }),
    plan: text({ optional: true }),
    period: duration({ optional: true, what: 'Time after which the limit starts again' }),
    resetsAt: time({ optional: true }),
  },
  watch: {
    nearly: { field: 'used', above: 80, limit: 'quota', title: 'Limit of {name}', why: '{used} used', tone: 'look' },
  },
});
