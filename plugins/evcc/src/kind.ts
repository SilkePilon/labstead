import { choice, defineKind, duration, energy, percent, power, state, text } from '@labstead/sdk';

export const modes = { off: 'Off', solar: 'Solar', minimum: 'Min and solar', fast: 'Fast' } as const;

export const chargePoint = defineKind({
  id: 'chargePoint',
  name: 'Charging point',
  plural: 'Charging points',
  what: 'A charger for an electric car',
  icon: 'car',
  group: 'Home',
  state: 'state',
  facts: ['charge', 'power', 'mode'],
  fields: {
    state: state({ charging: ['Charging', 'busy'], connected: ['Connected', 'ok'], free: ['Available', 'off'] }),
    mode: choice(modes, { label: 'Charge mode' }),
    vehicle: text({ optional: true }),
    charge: percent({ optional: true, history: true, label: 'Car battery', better: 'high' }),
    limit: percent({ optional: true, label: 'Charge limit' }),
    power: power({ history: true }),
    energy: energy({ optional: true, label: 'This session' }),
    timeLeft: duration({ optional: true }),
  },
  actions: {
    setMode: {
      name: 'Set charge mode',
      icon: 'car',
      permission: 'devices',
      input: { mode: choice({ off: 'Off', solar: 'Solar', fast: 'Fast' }, { label: 'Charge mode' }) },
      busy: 'Applying…',
      done: 'Changed',
    },
  },
});
