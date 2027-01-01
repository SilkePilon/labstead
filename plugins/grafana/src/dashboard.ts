import { defineKind, flag, text, texts } from '@labstead/sdk';

export const dashboard = defineKind({
  id: 'dashboard',
  name: 'Dashboard',
  plural: 'Dashboards',
  what: 'A page with charts in another program',
  icon: 'chart',
  group: 'General',
  facts: ['folder', 'tags'],
  fields: {
    starred: flag(),
    folder: text({ optional: true }),
    tags: texts({ optional: true }),
  },
  actions: {
    star: { name: 'Star', icon: 'pin', permission: 'devices', busy: 'Saving…', done: 'Starred' },
    unstar: { name: 'Remove star', icon: 'pin', permission: 'devices', busy: 'Saving…', done: 'Removed' },
  },
});
