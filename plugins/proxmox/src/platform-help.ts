import type { PlatformInfo } from '@labstead/sdk';
import { commands } from './commands.ts';

const [readOnly, control] = commands;

export const platformHelp: PlatformInfo = {
  order: 2,
  help: {
    address: {
      text: 'Proxmox VE asks for an API token',
      steps: [
        { text: 'Open *Shell* of a node in Proxmox VE and paste this command', copy: readOnly?.text },
        { text: 'Or this one, to also control guests and nodes', copy: control?.text },
        { text: 'Copy the line below *API token* into the field' },
      ],
    },
    role: {
      text: 'The API token has too few rights: {fault}',
      steps: [
        { text: 'Run this command again in *Shell* of a node. It repairs the rights', copy: readOnly?.text },
        { text: 'Use the new token that it prints, the old one ends' },
      ],
    },
    closed: {
      text: 'Proxmox VE does not answer',
      steps: [
        { text: 'Check if its web service runs', copy: 'systemctl status pveproxy' },
        { text: 'Check if port 8006 is open for this machine', copy: 'pve-firewall status' },
      ],
    },
  },
};
