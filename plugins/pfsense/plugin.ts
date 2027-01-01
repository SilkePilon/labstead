import { definePlugin, device, HostError, internet, issue, machine, update, vpn } from '@labstead/sdk';
import { fields, type SenseLab } from './src/api.ts';
import { collectDevices } from './src/devices.ts';
import { aboutOf, collectLine, collectSystem } from './src/system.ts';
import { collectUpdates } from './src/updates.ts';

async function power(lab: SenseLab, path: string) {
  await lab.post(`/api/v2/diagnostics/${path}`, {}).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied')
      throw new HostError('denied', 'The key has no right for this, or the REST API is set to read only');
    throw error;
  });
}

export default definePlugin({
  id: 'pfsense',
  name: 'pfSense',
  what: 'Firewall, internet line, devices and VPN',
  about:
    'Shows the load of a pfSense firewall, its gateways, the devices on the network and VPN. Needs the REST API package.',
  group: 'Network',
  popular: 42,
  logo: 'pfsense',
  provides: { machine, internet, device, vpn, issue, update },
  rank: { machine: 40, device: 10 },
  finds: [
    { port: 443, https: true, probe: { path: '/', contains: 'Login to pfSense' } },
    { port: 80, probe: { path: '/', contains: 'Login to pfSense' } },
  ],
  connect: {
    fields,
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Install the package from pfrest.org with the command below',
        'Under *System*, *REST API*, *Settings*, allow *API Key* as a way to sign in',
        'Under *System*, *User Manager*, add a user with the privileges below',
        'Sign in as that user, open *System*, *REST API*, *Keys*, and add a key',
      ],
      commands: [
        {
          label: 'Install the package',
          text: 'pkg-static add https://github.com/pfrest/pfSense-pkg-RESTAPI/releases/latest/download/pfSense-2.8.1-pkg-RESTAPI.pkg',
          what: 'For pfSense 2.8.1. Other versions have their own file',
        },
        {
          label: 'Privileges to read',
          text: 'api-v2-status-system-get, api-v2-system-version-get, api-v2-system-hostname-get, api-v2-status-interfaces-get, api-v2-status-gateways-get, api-v2-diagnostics-arp-table-get, api-v2-status-dhcp-server-leases-get, api-v2-system-packages-get',
        },
        {
          label: 'Privileges for VPN',
          text: 'api-v2-status-wireguard-peers-get, api-v2-status-openvpn-server-connections-get, api-v2-status-openvpn-clients-get, api-v2-status-ipsec-sas-get',
        },
        {
          label: 'Privileges for reboot and shut down',
          text: 'api-v2-diagnostics-reboot-post, api-v2-diagnostics-halt-system-post',
        },
      ],
      access: 'Read only, or reboot too',
      docs: 'https://pfrest.org/AUTHENTICATION_AND_AUTHORIZATION/',
    },
    test: async (lab) => {
      const { version, host } = await aboutOf(lab);
      return { name: 'pfSense', version, about: host };
    },
  },
  collect: {
    system: { every: '1m', gives: ['machine'], run: collectSystem },
    line: { every: '30s', gives: ['internet', 'issue'], run: collectLine },
    devices: { every: '1m', gives: ['device', 'vpn'], run: collectDevices },
    updates: { every: '12h', gives: ['update'], run: collectUpdates },
  },
  actions: {
    reboot: {
      on: 'machine',
      confirm: 'Reboot {name}? The internet stops meanwhile.',
      run: (lab) => power(lab, 'reboot'),
    },
    shutdown: {
      on: 'machine',
      confirm: 'Shut down {name}? The internet stops.',
      run: (lab) => power(lab, 'halt_system'),
    },
  },
});
