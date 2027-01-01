import { app, definePlugin, part } from '@labstead/sdk';

export default definePlugin({
  id: 'talker',
  name: 'Talker',
  what: 'Logs and events',
  about: 'Reads a stream of lines and a stream of events.',
  group: 'Other',
  icon: 'terminal',
  provides: { app, part },
  collect: {
    apps: {
      every: '1m',
      run: async () => ({
        app: { id: 'talker', name: 'Talker', state: 'running' },
        part: [
          { id: 'talker', name: 'talker', state: 'running', type: 'container' },
          { id: 'talker-1', name: 'talker-1', state: 'running', type: 'container' },
        ],
      }),
    },
  },
  actions: { restart: { on: ['app', 'part'], run: async (_lab, { item }) => item.kind } },
  watch: async (lab) => {
    for await (const { event, data } of lab.events('/events')) {
      lab.publish({ app: [{ id: 'talker', name: `${event} ${data}`, state: 'running' }] });
    }
  },
  logs: {
    on: ['app'],
    read: async function* (lab) {
      const answer = await lab.fetch('/log', { query: { follow: true } });
      for await (const text of answer.lines()) yield { text };
    },
  },
});
