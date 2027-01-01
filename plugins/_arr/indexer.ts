import { choice, count, defineKind, duration, state, text, time } from '@labstead/sdk';

export const indexer = defineKind({
  id: 'indexer',
  name: 'Indexer',
  plural: 'Indexers',
  what: 'A website or service that is searched for releases',
  icon: 'search',
  group: 'Media',
  state: 'state',
  facts: ['queries', 'responseTime'],
  fields: {
    state: state({ working: ['Working', 'ok'], failing: ['Failing', 'look'], disabled: ['Disabled', 'off'] }),
    type: choice({ torrent: 'Torrent', usenet: 'Usenet' }, { optional: true }),
    access: choice({ public: 'Public', semiPrivate: 'Semi-private', private: 'Private' }, { optional: true }),
    queries: count({ optional: true, history: true, counter: true, label: 'Searches' }),
    failures: count({ optional: true, history: true, counter: true, label: 'Failed searches' }),
    grabs: count({ optional: true, history: true, counter: true, label: 'Added releases' }),
    responseTime: duration({ optional: true, history: true, better: 'low', label: 'Response time' }),
    pausedUntil: time({ optional: true, label: 'Paused until', what: 'After several failures' }),
    problem: text({ optional: true }),
  },
  actions: {
    test: { name: 'Test', icon: 'activity', permission: 'requests', busy: 'Testing…', done: 'Working' },
    enable: { name: 'Enable', icon: 'check', permission: 'change', busy: 'Enabling…', done: 'Enabled' },
    disable: { name: 'Disable', icon: 'pause', permission: 'change', busy: 'Disabling…', done: 'Disabled' },
  },
});
