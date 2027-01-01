import { definePlugin, machine, platform, volume } from '@labstead/sdk';
import { readOnly } from './src/access.ts';
import { collect, readHistory, testConnection } from './src/api.ts';

export default definePlugin({
  id: 'proxmoxbackup',
  name: 'Proxmox Backup Server',
  what: 'State of the server and its storage',
  about: 'Shows if a Proxmox Backup Server runs, how busy its machine is and how full its storage is.',
  group: 'Storage',
  logo: 'proxmox',
  provides: { platform, machine, volume },
  rank: { machine: 10 },
  finds: [{ port: 8007, https: true, probe: { path: '/', contains: 'Proxmox Backup Server' } }],
  connect: {
    fields: {
      address: { type: 'address', example: 'https://192.0.2.11:8007' },
      token: { type: 'secret', label: 'API token', what: 'Token ID and secret with a colon between them' },
    },
    headers: { authorization: 'PBSAPIToken={token}' },
    guide: {
      get: 'Create an API token',
      steps: [
        'Open *Administration*, *Shell* in Proxmox Backup Server',
        'Paste the command below and press Enter',
        'Copy the line below *API token* into the field here',
      ],
      access: 'Read only',
      why: 'The command makes a user and a token with the role Audit',
      commands: [{ label: 'Read only', text: readOnly }],
      open: { label: 'Open server', path: '/' },
      docs: 'https://pbs.proxmox.com/docs/user-management.html#api-tokens',
    },
    test: testConnection,
  },
  collect: { state: { every: '30s', run: collect } },
  history: { on: ['machine', 'volume'], read: readHistory },
});
