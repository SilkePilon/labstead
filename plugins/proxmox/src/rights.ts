import { HostError } from '@labstead/sdk';
import { read } from './api.ts';
import type { ProxmoxLab } from './options.ts';

export type Rights = Record<string, Record<string, number>>;

const needed = {
  'Sys.Audit': 'nodes',
  'VM.Audit': 'guests',
  'Datastore.Audit': 'storage',
} as const;
const useful = { 'Sys.Syslog': 'logs of nodes' } as const;
const KEPT_FOR = 10 * 60_000;

let known: { at: number; rights: Promise<Rights> } | undefined;

export function rightsOf(lab: ProxmoxLab): Promise<Rights> {
  if (!known || Date.now() - known.at > KEPT_FOR) {
    const rights = read<Rights>(lab, '/access/permissions');
    known = { at: Date.now(), rights };
    rights.catch(() => {
      known = undefined;
    });
  }
  return known.rights;
}

export function hasRight(rights: Rights, path: string, right: string): boolean {
  for (let at = path; ; at = at.slice(0, at.lastIndexOf('/')) || '/') {
    const here = rights[at];
    if (here) return right in here;
    if (at === '/') return false;
  }
}

export const missingRights = (rights: Rights): string[] =>
  [...Object.entries(needed), ...Object.entries(useful)]
    .filter(([right]) => !Object.values(rights).some((here) => right in here))
    .map(([right, what]) => `${right} for ${what}`);

export function checkRights(rights: Rights): void {
  const all = new Set(Object.values(rights).flatMap((here) => Object.keys(here)));
  if (all.size === 0)
    throw new HostError(
      'denied',
      'The API token has no rights. Add a permission for the token itself, or switch off Privilege Separation',
    );
  const missing = Object.entries(needed).filter(([right]) => !all.has(right));
  if (missing.length === 0) return;
  const list = missing.map(([right, what]) => `${right} for ${what}`).join(', ');
  throw new HostError('denied', `The API token lacks ${list}`);
}

const actionRights: Record<string, string> = {
  start: 'VM.PowerMgmt',
  shutdown: 'VM.PowerMgmt',
  reboot: 'VM.PowerMgmt',
  powerOff: 'VM.PowerMgmt',
  suspend: 'VM.PowerMgmt',
  resume: 'VM.PowerMgmt',
  move: 'VM.Migrate',
  terminal: 'VM.Console',
  setup: 'VM.Config.Options',
};
export const lackedByGuest = (rights: Rights, vmid: number): string[] =>
  Object.entries(actionRights).flatMap(([name, right]) => (hasRight(rights, `/vms/${vmid}`, right) ? [] : [name]));

const nodeRights: Record<string, string> = {
  start: 'Sys.PowerMgmt',
  shutdown: 'Sys.PowerMgmt',
  reboot: 'Sys.PowerMgmt',
  terminal: 'Sys.Console',
  logs: 'Sys.Syslog',
};
export const lackedByNode = (rights: Rights, node: string): string[] =>
  Object.entries(nodeRights).flatMap(([name, right]) => (hasRight(rights, `/nodes/${node}`, right) ? [] : [name]));
