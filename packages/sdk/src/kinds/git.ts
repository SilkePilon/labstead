import { choice, count, duration, flag, link, ref, state, text, time, version } from '../fields.ts';
import { defineKind } from '../kind.ts';
import { stop } from './actions.ts';
import { approvalStates, healthStates, jobStates, syncStates } from './states.ts';

export const repo = defineKind({
  id: 'repo',
  name: 'Repository',
  plural: 'Repositories',
  what: 'A git repository',
  icon: 'branch',
  group: 'Git',
  facts: ['pushedAt', 'pulls'],
  fields: {
    branch: text({ optional: true, label: 'Main branch' }),
    pushedAt: time({ optional: true, label: 'Last push' }),
    pulls: count({ optional: true, label: 'Open pull requests' }),
    issues: count({ optional: true, label: 'Open issues' }),
    private: flag({ optional: true }),
  },
});

export const change = defineKind({
  id: 'change',
  name: 'Change',
  plural: 'Changes',
  what: 'A commit, or a change the site made without git',
  icon: 'commit',
  group: 'Git',
  facts: ['author', 'at'],
  same: { sure: ['commit'] },
  fields: {
    at: time(),
    author: text({ optional: true }),
    automatic: flag({ optional: true, what: 'True when a service made it, not a person' }),
    type: choice(
      {
        update: 'Update',
        settings: 'Settings',
        install: 'Installation',
        remove: 'Removal',
        undo: 'Rollback',
        other: 'Other',
      },
      { optional: true },
    ),
    before: version({ optional: true }),
    after: version({ optional: true }),
    repo: ref('repo', { optional: true, label: 'Repository' }),
    branch: text({ optional: true }),
    commit: text({ optional: true }),
    undoneAt: time({ optional: true, label: 'Rolled back' }),
  },
});

export const pullRequest = defineKind({
  id: 'pullRequest',
  name: 'Pull request',
  plural: 'Pull requests',
  what: 'A proposed change that waits for a decision',
  icon: 'pull',
  group: 'Git',
  state: 'state',
  facts: ['author', 'openedAt'],
  fields: {
    state: state(approvalStates, { what: 'Approved once it is merged, declined when closed' }),
    repo: ref('repo', { optional: true, label: 'Repository' }),
    author: text({ optional: true }),
    openedAt: time({ optional: true }),
    checks: choice({ running: 'Running', passed: 'Passed', failed: 'Failed' }, { optional: true }),
    branch: text({ optional: true }),
    into: text({ optional: true }),
  },
  actions: {
    merge: {
      name: 'Merge',
      icon: 'merge',
      permission: 'change',
      confirm: 'Merge {name}?',
      busy: 'Merging…',
      done: 'Merged',
    },
    close: {
      name: 'Close',
      icon: 'close',
      permission: 'change',
      confirm: 'Close {name}?',
      busy: 'Closing…',
      done: 'Closed',
    },
  },
});

export const build = defineKind({
  id: 'build',
  name: 'Build',
  plural: 'Builds',
  what: 'One run of a pipeline',
  icon: 'build',
  group: 'Git',
  state: 'state',
  facts: ['took', 'startedAt'],
  fields: {
    state: state(jobStates),
    repo: ref('repo', { optional: true, label: 'Repository' }),
    branch: text({ optional: true }),
    commit: text({ optional: true }),
    startedAt: time({ optional: true }),
    took: duration({ optional: true, label: 'Duration' }),
    problem: text({ optional: true }),
  },
  actions: {
    retry: { name: 'Retry', icon: 'restart', permission: 'jobs', busy: 'Starting…', done: 'Started' },
    cancel: { name: 'Cancel', icon: 'close', permission: 'jobs', busy: 'Canceling…', done: 'Canceled' },
  },
});

export const gitops = defineKind({
  id: 'gitops',
  name: 'GitOps app',
  plural: 'GitOps apps',
  what: 'A set of files in git that is kept the same as what runs',
  icon: 'sync',
  group: 'Git',
  state: 'state',
  facts: ['health', 'syncedAt'],
  fields: {
    state: state(syncStates),
    health: state(healthStates, { optional: true }),
    repo: link({ optional: true, label: 'Repository' }),
    path: text({ optional: true }),
    branch: text({ optional: true }),
    commit: text({ optional: true }),
    syncedAt: time({ optional: true, label: 'Last sync' }),
    automatic: flag({ optional: true, label: 'Syncs automatically' }),
    problem: text({ optional: true }),
  },
  watch: {
    outOfSync: {
      field: 'state',
      is: ['outOfSync'],
      for: '15m',
      title: '{name} is out of sync',
      why: '{problem}',
      tone: 'look',
      fix: 'sync',
    },
    health: { field: 'health', is: ['failed'], for: '5m', title: '{name} failed', why: '{problem}', tone: 'bad' },
  },
  actions: {
    sync: { name: 'Sync', icon: 'sync', permission: 'change', busy: 'Syncing…', done: 'Synced' },
    refresh: { name: 'Check for changes', icon: 'search', permission: 'jobs', busy: 'Checking…', done: 'Checked' },
    undo: {
      name: 'Roll back',
      icon: 'undo',
      permission: 'change',
      strong: true,
      input: { commit: text({ optional: true, what: 'The previous one when left out' }) },
      confirm: 'Roll back {name}?',
      busy: 'Rolling back…',
      done: 'Rolled back',
    },
  },
});

export const agent = defineKind({
  id: 'agent',
  name: 'Coding agent',
  plural: 'Coding agents',
  what: 'An agent that works on code, with its task',
  icon: 'terminal',
  group: 'Git',
  permission: 'logs',
  state: 'state',
  facts: ['changedAt', 'project'],
  fields: {
    state: state(
      { ...jobStates, pending: ['Pending approval', 'look'] },
      { what: 'Pending while it waits for an answer' },
    ),
    project: text({ optional: true }),
    question: text({ optional: true }),
    startedAt: time({ optional: true }),
    changedAt: time({ optional: true }),
  },
  actions: {
    answer: {
      name: 'Answer',
      icon: 'send',
      permission: 'change',
      input: { text: text() },
      busy: 'Sending…',
      done: 'Sent',
    },
    stop: stop('change'),
  },
});
