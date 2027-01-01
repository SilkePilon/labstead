import { app, definePlugin, stat } from '@labstead/sdk';
import { collect, readFacts, versionOf } from './src/broker.ts';

export default definePlugin({
  id: 'mosquitto',
  name: 'Mosquitto',
  what: 'Clients and messages of the MQTT broker',
  about: 'Shows if the MQTT broker runs, how many clients are connected and how many messages arrive.',
  group: 'Home',
  popular: 62,
  logo: 'mosquitto',
  provides: { app, stat },
  finds: { images: ['eclipse-mosquitto'], charts: ['mosquitto'], port: 1883 },
  connect: {
    via: 'mqtt',
    fields: {
      address: { type: 'address', label: 'Address', example: 'mqtt://192.0.2.10:1883' },
      user: { type: 'text', label: 'User', optional: true },
      password: { type: 'secret', label: 'Password', optional: true },
    },
    guide: {
      get: 'Create user',
      steps: [
        'Run the command below next to the broker and choose a password',
        'Restart Mosquitto, or send it a HUP signal',
        'With an access list, let the user read *$SYS/#*',
      ],
      commands: [{ label: 'Create user', text: 'mosquitto_passwd /mosquitto/config/passwd labstead' }],
      access: 'Read only',
      docs: 'https://mosquitto.org/documentation/authentication-methods/',
    },
    test: async (lab) => ({ name: 'Mosquitto', version: versionOf(await readFacts(lab)) }),
  },
  collect: { broker: { every: '1m', gives: ['app', 'stat'], run: collect } },
});
