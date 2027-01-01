import { count, definePlugin, device, internet, machine, update } from '@labstead/sdk';
import { fields, openSession, settings, test } from './src/api.ts';
import { change, collectClients } from './src/clients.ts';
import { collectGear, cyclePort, installFirmware, restart } from './src/gear.ts';
import { collectInternet, testSpeed } from './src/internet.ts';

export default definePlugin({
  id: 'unifi',
  name: 'UniFi Network',
  what: 'Wi-Fi, switches, devices and the internet line',
  about:
    'Shows access points, switches, gateways and every device on the network, blocks devices, restarts hardware and installs firmware.',
  group: 'Network',
  popular: 69,
  logo: 'unifi',
  provides: { machine, device, internet, update },
  rank: { device: 30 },
  finds: [
    {
      images: [
        'linuxserver/unifi-network-application',
        'linuxserver/unifi-controller',
        'jacobalberty/unifi',
        'goofball222/unifi',
      ],
      charts: ['unifi', 'unifi-controller', 'unifi-network-application'],
      port: 8443,
      https: true,
      probe: { path: '/status', contains: '"server_version"' },
    },
    { port: 443, https: true, probe: { path: '/', contains: '<title>UniFi OS' } },
    { images: ['giiibates/unifi-os-server'], port: 11_443, https: true, probe: { path: '/', contains: 'UniFi OS' } },
  ],
  settings,
  connect: {
    fields,
    headers: { 'X-API-KEY': '{key}' },
    cookies: true,
    session: openSession,
    guide: {
      get: 'Create API key',
      steps: [
        'With UniFi OS: open *Integrations* and select *Create New API Key*',
        'Without UniFi OS: open *Settings*, then *Admins*, and add an account',
        'Choose the role *View Only*, or *Site Administrator* to control devices',
      ],
      access: 'Read only, or one site',
      docs: 'https://help.ui.com/hc/en-us/articles/30076656117655',
    },
    test,
  },
  collect: {
    gear: { every: '30s', gives: ['machine', 'update'], run: collectGear },
    clients: { every: '30s', gives: ['device'], run: collectClients },
    internet: { every: '1m', gives: ['internet'], run: collectInternet },
  },
  actions: {
    reboot: { on: 'machine', when: { state: ['online'] }, run: (lab, { item }) => restart(lab, item.id) },
    cyclePort: {
      name: 'Power cycle port',
      icon: 'power',
      on: 'machine',
      permission: 'machines',
      what: 'Turns the PoE power of one port off and on, which restarts the device behind it.',
      when: { state: ['online'] },
      input: { port: count({ min: 1, label: 'Port' }) },
      confirm: 'Turn a port of {name} off and on?',
      busy: 'Restarting…',
      done: 'Restarted',
      run: (lab, { item, input }) => cyclePort(lab, item.id, Number(input.port)),
    },
    block: {
      on: 'device',
      when: { state: ['online', 'offline'] },
      run: (lab, { item }) => change(lab, 'block-sta', item.id),
    },
    unblock: {
      on: 'device',
      when: { state: ['blocked'] },
      run: (lab, { item }) => change(lab, 'unblock-sta', item.id),
    },
    reconnect: { on: 'device', when: { state: ['online'] }, run: (lab, { item }) => change(lab, 'kick-sta', item.id) },
    test: { on: 'internet', timeout: '4m', run: testSpeed },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => installFirmware(lab, item.id) },
});
