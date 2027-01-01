import { definePlugin, device, internet, issue, machine, update, vpn } from '@labstead/sdk';
import { fields, mayUse, type SenseLab } from './src/api.ts';
import { collectDevices } from './src/devices.ts';
import { collectLine } from './src/line.ts';
import { collectSystem, identityOf } from './src/system.ts';
import { collectUpdates, install } from './src/updates.ts';

async function power(lab: SenseLab, how: 'reboot' | 'halt') {
  const { status } = await lab.post<{ status: string }>(`/api/core/system/${how}`, {});
  if (status !== 'ok') throw new Error('OPNsense refuses this');
}

export default definePlugin({
  id: 'opnsense',
  name: 'OPNsense',
  what: 'Firewall, internet line, devices and VPN',
  about:
    'Shows the load of an OPNsense firewall, its gateways, the devices on the network and VPN, and installs its updates.',
  group: 'Network',
  popular: 42,
  logo: 'opnsense',
  provides: { machine, internet, device, vpn, issue, update },
  rank: { machine: 40, device: 10 },
  finds: [
    { port: 443, https: true, probe: { path: '/', contains: '| OPNsense</title>' } },
    { port: 80, probe: { path: '/', contains: '| OPNsense</title>' } },
  ],
  connect: {
    fields,
    basic: { user: '{key}', password: '{secret}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *System*, *Access*, *Users* and add a user with a random password',
        'Under *Privileges*, choose the ones from the list below',
        'Select *Create and download API key* next to the user',
        'Copy the key and the secret from the downloaded file',
      ],
      commands: [
        {
          label: 'Privileges to read',
          text: 'Lobby: Dashboard, Status: Interfaces, Reporting: Traffic, System: Gateways, Diagnostics: ARP Table, System: Deny config write',
        },
        {
          label: 'Names of devices and VPN',
          text: 'Services: Dnsmasq DNS/DHCP: Settings or Services: DHCP: Kea(v4), VPN: WireGuard: Status, Status: OpenVPN, Status: IPsec',
        },
        { label: 'Updates and reboot', text: 'System: Firmware, Diagnostics: Reboot System, Diagnostics: Halt system' },
      ],
      access: 'Read only, or reboot and updates too',
      open: { label: 'Open users', path: '/ui/auth/user' },
      docs: 'https://docs.opnsense.org/development/how-tos/api.html',
    },
    test: async (lab) => {
      const { name, version } = await identityOf(lab);
      const [reboot, halt, firmware] = await Promise.all(
        ['core/system/reboot', 'core/system/halt', 'core/firmware/running'].map((path) => mayUse(lab, path)),
      );
      return {
        name: 'OPNsense',
        version,
        about: name,
        cannot: [...(reboot ? [] : ['reboot']), ...(halt ? [] : ['shutdown']), ...(firmware ? [] : ['updates'])],
      };
    },
  },
  collect: {
    system: { every: '1m', gives: ['machine'], run: collectSystem },
    line: { every: '30s', gives: ['internet', 'issue'], run: collectLine },
    devices: { every: '1m', gives: ['device', 'vpn'], run: collectDevices },
    updates: { every: '6h', gives: ['update'], run: collectUpdates },
  },
  actions: {
    reboot: {
      on: 'machine',
      confirm: 'Reboot {name}? The internet stops meanwhile.',
      run: (lab) => power(lab, 'reboot'),
    },
    shutdown: { on: 'machine', confirm: 'Shut down {name}? The internet stops.', run: (lab) => power(lab, 'halt') },
  },
  updates: { on: ['update'], install: (lab, { update: item }) => install(lab, item) },
});
