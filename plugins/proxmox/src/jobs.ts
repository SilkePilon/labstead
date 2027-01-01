import type { Draft, job } from '@labstead/sdk';
import { readIfAllowed, write } from './api.ts';
import { ready } from './basics.ts';
import { inGroups } from './groups.ts';
import { memory, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { guestId, ownId, type Placed } from './places.ts';
import { hasRight, type Rights, rightsOf } from './rights.ts';

type Job = Draft<typeof job>;
interface Replication {
  id: string;
  guest: number;
  vmtype: 'qemu' | 'lxc';
  target?: string;
  schedule?: string;
  disable?: number;
  pid?: number;
  error?: string;
  fail_count?: number;
  last_sync?: number;
  last_try?: number;
  next_sync?: number;
  duration?: number;
}
interface RealmSync {
  id: string;
  realm: string;
  schedule: string;
  enabled: number;
  'last-run'?: number;
  'next-run'?: number;
}

const MINUTE = 60_000;
const named: Record<string, number> = { minutely: 1, hourly: 60, daily: 1440, weekly: 10_080 };

export function everyOf(schedule: string): number | undefined {
  const minutes = named[schedule] ?? Number(/^\*(?::\d+)?\/(\d+)$/.exec(schedule)?.[1]);
  return minutes > 0 ? minutes * MINUTE : undefined;
}
const timesOf = (schedule: string): Pick<Job, 'every' | 'schedule'> => {
  const every = everyOf(schedule);
  return every ? { every } : { schedule };
};
const at = (seconds: number | undefined) => (seconds ? seconds * 1000 : undefined);

const nameOf = (vmid: number) => {
  const guest = memory.resources.find((entry) => 'vmid' in entry && entry.vmid === vmid);
  return guest && 'name' in guest && guest.name ? guest.name : String(vmid);
};

function stateOf(one: Replication): Job['state'] {
  if (one.pid) return 'running';
  if (one.error || one.fail_count) return 'failed';
  return one.last_sync ? 'succeeded' : 'scheduled';
}

function replicationJob(one: Replication, rights: Rights): Job {
  const enabled = !one.disable;
  const may = hasRight(rights, `/vms/${one.guest}`, 'VM.Replicate');
  return {
    id: `replication/${one.id}`,
    name: `Replicate ${nameOf(one.guest)} to ${one.target}`,
    machine: guestId({ type: one.vmtype, vmid: one.guest }),
    state: stateOf(one),
    enabled,
    ...timesOf(one.schedule ?? '*/15'),
    nextAt: enabled ? at(one.next_sync) : undefined,
    lastAt: at(one.last_try ?? one.last_sync),
    took: one.duration === undefined ? undefined : one.duration * 1000,
    problem: one.error?.trim(),
    cannot: [...(may ? [enabled ? 'enable' : 'disable'] : ['run', 'enable', 'disable']), ...(enabled ? [] : ['run'])],
  };
}

const realmJob = (one: RealmSync): Job => ({
  id: `realm/${one.id}`,
  name: `Sync users of ${one.realm}`,
  state: one['last-run'] ? 'succeeded' : 'scheduled',
  enabled: Boolean(one.enabled),
  ...timesOf(one.schedule),
  nextAt: at(one['next-run']),
  lastAt: at(one['last-run']),
  cannot: ['run', 'enable', 'disable', 'logs'],
});

export async function collectJobs(lab: ProxmoxLab) {
  await ready(lab);
  const [rights, realms, ...lists] = await Promise.all([
    rightsOf(lab),
    readIfAllowed<RealmSync[]>(lab, '/cluster/jobs/realm-sync'),
    inGroups(onlineNodes(), 4, (node) => readIfAllowed<Replication[]>(lab, `/nodes/${node}/replication`)),
  ]);
  if (onlineNodes().length > 0 && lists.flat().every((list) => list === undefined)) return undefined;
  const replications = lists.flat().flatMap((list) => list ?? []);
  return { job: [...replications.map((one) => replicationJob(one, rights)), ...(realms ?? []).map(realmJob)] };
}

const replicationOf = (lab: ProxmoxLab, item: Placed) => ownId(item, lab.connection.id).replace(/^replication\//, '');

export const sourceOf = (id: string): { node: string } => {
  const vmid = Number(id.split('-')[0]);
  const guest = memory.resources.find((entry) => 'vmid' in entry && entry.vmid === vmid);
  if (!guest) throw new Error(`Guest ${vmid} does not exist anymore`);
  return { node: guest.node };
};

export async function runJob(lab: ProxmoxLab, item: Placed): Promise<void> {
  await ready(lab);
  const id = replicationOf(lab, item);
  await write(lab, 'POST', `/nodes/${sourceOf(id).node}/replication/${id}/schedule_now`);
  lab.step('Started on the next minute');
  lab.refresh('jobs');
}

export async function switchJob(lab: ProxmoxLab, item: Placed, enabled: boolean): Promise<void> {
  await write(lab, 'PUT', `/cluster/replication/${replicationOf(lab, item)}`, { disable: !enabled });
  lab.refresh('jobs');
}

export const jobLogPath = (lab: ProxmoxLab, item: Placed) => {
  const id = replicationOf(lab, item);
  return `/nodes/${sourceOf(id).node}/replication/${id}/log`;
};
