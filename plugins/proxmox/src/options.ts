import { address, choice, flag, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({
    optional: false,
    label: 'Address',
    example: 'https://192.0.2.10:8006',
  }),
  token: secret({
    optional: false,
    label: 'API token',
    what: 'Token ID and secret with an equals sign between them',
    example: 'labstead@pve!site=12345678-90ab-cdef-1234-567890abcdef',
  }),
  sshKey: secret({
    optional: true,
    label: 'SSH key',
    what: 'Private key of root. Needed for updates, commands in containers and temperatures',
  }),
  sshPassword: secret({ optional: true, label: 'SSH password', what: 'Instead of a key' }),
  sshUser: text({ optional: true, label: 'SSH user', example: 'root' }),
  sshAddress: text({ optional: true, label: 'SSH address', example: '192.0.2.10:22', what: 'Only when it differs' }),
};

export const settings = {
  guests: choice(
    { shutdown: 'Shut down', move: 'Move to other nodes' },
    {
      default: 'shutdown',
      label: 'Guests during a node reboot',
      what: 'Guests that cannot move are shut down and started again afterwards',
    },
  ),
  reboot: flag({ default: false, label: 'Reboot after a kernel update' }),
};

export type ProxmoxLab = LabOf<typeof fields, typeof settings>;
