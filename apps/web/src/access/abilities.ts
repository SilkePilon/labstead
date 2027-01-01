import type { AccountKind } from '@labstead/protocol';
import { type Permission, permissions, type Rule } from '@labstead/sdk';
import type { IconName } from '../ui/icon';

export interface Ability {
  id: Permission;
  name: string;
  what: string;
  icon: IconName;
}
const facts: Record<Permission, [name: string, what: string, icon: IconName]> = {
  status: ['View status', 'Apps, machines, metrics and events', 'eye'],
  logs: ['Read logs', 'Can contain personal data', 'terminal'],
  pages: ['Edit pages', 'Adds, moves and removes widgets', 'arrange'],
  devices: ['Control devices', 'Lights and switches', 'bulb'],
  requests: ['Approve requests', 'Movies and series', 'film'],
  alerts: ['Mute alerts', 'Stops the reminders of an open alert', 'mute'],
  jobs: ['Run jobs', 'Starts scheduled jobs', 'play'],
  propose: ['Propose changes', 'Prepares a change for review', 'fileedit'],
  restart: ['Restart apps', 'Short downtime for the app', 'restart'],
  updates: ['Install updates', 'Rolls back when the check fails', 'update'],
  install: ['Install apps', 'From the catalog', 'package'],
  change: ['Change apps', 'Changes memory, variables and other settings', 'sliders'],
  machines: ['Restart machines', 'Interrupts the apps on the machine', 'reboot'],
  delete: ['Delete data', 'Removes apps and their volumes', 'trash'],
  shell: ['Open terminal', 'Runs commands in an app or on a machine', 'code'],
  secrets: ['Read secrets', 'Reveals one value at a time', 'key'],
  plugins: ['Add plugins', 'Includes the permissions of the plugin', 'puzzle'],
  access: ['Manage access', 'Accounts, permissions and all settings', 'userkey'],
};
export const abilities: Ability[] = permissions.map((id) => {
  const [name, what, icon] = facts[id];
  return { id, name, what, icon };
});

export interface Level {
  id: string;
  name: string;
  note: string;
  icon: IconName;
  strong?: boolean;
  allow: readonly Permission[];
  ask?: readonly Permission[];
}
const see: Permission[] = ['status', 'logs'];
const daily: Permission[] = ['pages', 'devices', 'requests', 'alerts', 'jobs', 'propose'];
const operate: Permission[] = ['restart', 'updates', 'install', 'change'];
const heavy: Permission[] = ['machines', 'plugins'];
const last: Permission[] = ['delete', 'shell', 'secrets'];
export const levels: Record<AccountKind, Level[]> = {
  user: [
    { id: 'guest', name: 'Guest', note: 'Views status', icon: 'eye', allow: ['status'] },
    {
      id: 'member',
      name: 'Member',
      note: 'Everyday actions',
      icon: 'user',
      allow: ['status', 'pages', 'devices', 'requests', 'alerts', 'jobs', 'restart'],
    },
    { id: 'admin', name: 'Admin', note: 'Manages everything', icon: 'access', allow: permissions },
  ],
  assistant: [
    { id: 'read', name: 'Read only', note: 'Answers questions', icon: 'eye', allow: see },
    {
      id: 'ask',
      name: 'Require approval',
      note: 'Asks before changes',
      icon: 'shield',
      allow: [...see, 'pages', 'propose'],
      ask: ['devices', 'requests', 'alerts', 'jobs', ...operate, ...heavy],
    },
    {
      id: 'full',
      name: 'Full access',
      note: 'Acts without approval',
      icon: 'power',
      strong: true,
      allow: [...see, ...daily, ...operate, ...heavy],
      ask: last,
    },
  ],
  agent: [
    { id: 'read', name: 'Read only', note: 'Status and logs', icon: 'eye', allow: see },
    {
      id: 'propose',
      name: 'Propose changes',
      note: 'Waits for approval',
      icon: 'fileedit',
      allow: [...see, 'pages', 'propose'],
    },
    {
      id: 'full',
      name: 'Full access',
      note: 'Changes apps directly',
      icon: 'power',
      strong: true,
      allow: [...see, ...daily, ...operate, 'machines'],
    },
  ],
};
export const marksFor: Record<AccountKind, Rule[]> = {
  user: ['allow', 'block'],
  assistant: ['allow', 'ask', 'block'],
  agent: ['allow', 'block'],
};
export const isLocked = (kind: AccountKind, id: Permission) => id === 'access' && kind !== 'user';
