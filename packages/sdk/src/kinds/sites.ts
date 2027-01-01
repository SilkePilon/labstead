import { count, duration, rows, state, text, texts, time, version } from '../fields.ts';
import { defineKind } from '../kind.ts';
import { appStates, jobStates } from './states.ts';

export const site = defineKind({
  id: 'site',
  name: 'Site',
  plural: 'Sites',
  what: 'A website with its visitors',
  icon: 'globe',
  group: 'Sites',
  state: 'state',
  facts: ['visitors', 'responseTime', 'errors'],
  same: { sure: ['hosts'] },
  fields: {
    state: state(appStates, { optional: true }),
    hosts: texts({ optional: true, label: 'Host names' }),
    visitors: count({ optional: true, history: true, counter: true }),
    online: count({ optional: true, history: true, label: 'Online now' }),
    views: count({ optional: true, history: true, counter: true, label: 'Page views' }),
    requests: count({ optional: true, history: true, counter: true }),
    errors: count({ optional: true, history: true, counter: true }),
    blocked: count({ optional: true, history: true, counter: true, label: 'Blocked requests' }),
    responseTime: duration({ optional: true, history: true, better: 'low' }),
    version: version({ optional: true }),
    deployedAt: time({ optional: true }),
    countries: rows(
      { code: text({ what: 'Two letters, ISO 3166', example: 'NL' }), visitors: count() },
      { optional: true, what: 'Today' },
    ),
    pages: rows({ path: text(), title: text({ optional: true }), views: count() }, { optional: true, what: 'Today' }),
  },
  watch: {
    down: { field: 'state', is: ['down'], for: '2m', title: '{name} is down', tone: 'bad' },
  },
});

export const post = defineKind({
  id: 'post',
  name: 'Post',
  plural: 'Posts',
  what: 'A scheduled or published message on a social network',
  icon: 'calendar',
  group: 'Sites',
  state: 'state',
  facts: ['publishAt', 'network'],
  fields: {
    state: state(jobStates),
    network: text({ example: 'Mastodon' }),
    publishAt: time(),
    text: text({ optional: true }),
    problem: text({ optional: true }),
  },
  watch: {
    failed: { field: 'state', is: ['failed'], title: 'Post on {network} failed', why: '{problem}', tone: 'look' },
  },
  actions: {
    publish: {
      name: 'Publish now',
      icon: 'send',
      permission: 'change',
      confirm: 'Publish {name} now?',
      busy: 'Publishing…',
      done: 'Published',
    },
    remove: {
      name: 'Remove',
      icon: 'trash',
      permission: 'change',
      confirm: 'Remove {name}?',
      busy: 'Removing…',
      done: 'Removed',
    },
  },
});
