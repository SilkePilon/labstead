import { definePlugin, HostError, printer } from '@labstead/sdk';
import { collectPrinter, control } from './src/print.ts';

const pageOf = (address: string) => {
  const place = address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}/`;
};

export default definePlugin({
  id: 'octoprint',
  name: 'OctoPrint',
  what: 'Progress of a 3D print',
  about: 'Shows what the 3D printer is doing and how long it still takes, and pauses or cancels a print.',
  group: 'Home',
  popular: 42,
  logo: 'octoprint',
  provides: { printer },
  finds: [
    {
      images: ['octoprint/octoprint', 'ghcr.io/octoprint/octoprint'],
      port: 80,
      names: ['octopi'],
      probe: { path: '/', contains: 'OctoPrint' },
    },
    { port: 5000, probe: { path: '/', contains: 'OctoPrint' } },
  ],
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://octopi.local' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { 'X-Api-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open the menu with the user name, then *User Settings*',
        'Choose *Application Keys* and enter a name for this site',
        'Select *Generate* and copy the key',
      ],
      access: 'Everything the user may do',
      wide: true,
      why: 'A key has the rights of its user. An own user with the group *Operators* is enough',
      docs: 'https://docs.octoprint.org/en/main/bundledplugins/appkeys.html',
    },
    test: async (lab) => {
      const { server } = await lab.get<{ server: string }>('/api/version').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'denied') throw new HostError('login', 'The API key is wrong');
        throw error;
      });
      return { name: 'OctoPrint', version: server };
    },
  },
  collect: {
    printer: {
      every: '10s',
      run: async (lab) => ({ printer: await collectPrinter(lab, pageOf(lab.config.address)) }),
    },
  },
  actions: {
    pause: { on: 'printer', run: (lab) => control(lab, 'pause') },
    resume: { on: 'printer', run: (lab) => control(lab, 'resume') },
    cancel: { on: 'printer', run: (lab) => control(lab, 'cancel') },
  },
});
