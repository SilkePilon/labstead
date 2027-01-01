import { defineKind, definePlugin, machine, sensor, temperature } from '@labstead/sdk';
import { celsius } from './src/units.ts';

const heater = defineKind({
  id: 'heater',
  name: 'Heater',
  plural: 'Heaters',
  what: 'A heater of a swimming pool',
  icon: 'temp',
  group: 'Home',
  facts: ['water'],
  fields: { water: temperature({ history: true }) },
});

export default definePlugin({
  id: 'pool',
  name: 'Pool heater',
  what: 'Water temperature',
  about: 'Reads the temperature of the water and switches the heater.',
  group: 'Home',
  icon: 'temp',
  sees: [machine],
  provides: { heater, sensor },
  connect: {
    fields: { address: { type: 'address', example: 'http://192.0.2.20' } },
    headers: { Accept: 'application/json' },
    test: async (lab) => {
      const { version } = await lab.get('/status');
      return { version };
    },
  },
  collect: {
    water: {
      every: '30s',
      gives: ['heater'],
      run: async (lab) => {
        const { fahrenheit } = await lab.get<{ fahrenheit: number }>('/status');
        return { heater: { id: 'pool', name: 'Pool', water: celsius(fahrenheit) } };
      },
    },
  },
  actions: {
    heat: {
      name: 'Start heater',
      on: 'heater',
      permission: 'devices',
      run: async (lab) => {
        const answer = await lab.post('/heater', { on: true });
        lab.refresh('water');
        return answer;
      },
    },
    drain: { name: 'Drain pool', on: 'heater', permission: 'delete', run: (lab) => lab.post('/drain') },
  },
});
