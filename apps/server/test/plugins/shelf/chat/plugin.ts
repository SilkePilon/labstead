import { definePlugin } from '@labstead/sdk';

export default definePlugin({
  id: 'chat',
  name: 'Chat',
  what: 'Sends messages',
  about: 'A message channel that also receives.',
  group: 'Notifications',
  icon: 'bell',
  reach: ['chat.example.com'],
  connect: {
    via: 'none',
    fields: {
      room: { type: 'text' },
      address: { type: 'address', optional: true },
      token: { type: 'secret', optional: true },
    },
    test: async () => {},
  },
  notifier: { send: async (lab, message) => lab.log(message.title) },
  receiver: {
    what: 'Messages of the chat',
    wait: '5s',
    handle: async (lab, { method, path, text: body }) => ({
      json: { method, path, body, room: lab.config.room },
      headers: { 'content-type': 'text/html', 'set-cookie': 'a=b', 'x-room': lab.config.room },
    }),
  },
});
