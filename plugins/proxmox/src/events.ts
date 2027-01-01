import type { Draft, event } from '@labstead/sdk';
import { readIfAllowed } from './api.ts';
import { ready } from './basics.ts';
import { inGroups } from './groups.ts';
import { memory, onlineNodes } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';
import { isGood } from './tasks.ts';

type Event = Draft<typeof event>;
export interface TaskEntry {
  upid: string;
  node: string;
  type: string;
  id?: string;
  starttime: number;
  endtime?: number;
  status?: string;
  user: string;
}

const DAYS = 3;
const MOST = 200;
const words: Record<string, [name: string, type: Event['type']]> = {
  qmstart: ['Start', 'start'],
  vzstart: ['Start', 'start'],
  hastart: ['Start', 'start'],
  qmresume: ['Resume', 'start'],
  vzresume: ['Resume', 'start'],
  qmstop: ['Force off', 'stop'],
  vzstop: ['Force off', 'stop'],
  qmshutdown: ['Shut down', 'stop'],
  vzshutdown: ['Shut down', 'stop'],
  hashutdown: ['Shut down', 'stop'],
  hastop: ['Stop', 'stop'],
  qmsuspend: ['Suspend', 'stop'],
  qmpause: ['Suspend', 'stop'],
  vzsuspend: ['Suspend', 'stop'],
  qmreboot: ['Reboot', 'restart'],
  vzreboot: ['Reboot', 'restart'],
  qmreset: ['Reset', 'restart'],
  qmigrate: ['Move', 'maintenance'],
  vzmigrate: ['Move', 'maintenance'],
  hamigrate: ['Move', 'maintenance'],
  qmconfig: ['Change settings of', 'maintenance'],
  qmresize: ['Grow disk of', 'maintenance'],
  resize: ['Grow disk of', 'maintenance'],
  qmsnapshot: ['Snapshot', 'maintenance'],
  vzsnapshot: ['Snapshot', 'maintenance'],
  qmrollback: ['Roll back', 'maintenance'],
  vzrollback: ['Roll back', 'maintenance'],
  qmcreate: ['Create', 'maintenance'],
  vzcreate: ['Create', 'maintenance'],
  qmclone: ['Clone', 'maintenance'],
  vzclone: ['Clone', 'maintenance'],
  qmdestroy: ['Delete', 'maintenance'],
  vzdestroy: ['Delete', 'maintenance'],
  startall: ['Start guests on', 'maintenance'],
  stopall: ['Shut down guests on', 'maintenance'],
  migrateall: ['Move guests from', 'maintenance'],
  aptupdate: ['Refresh package list of', 'maintenance'],
  zfscreate: ['Create pool on', 'maintenance'],
  cephcreateosd: ['Create OSD on', 'maintenance'],
};
const routine = new Set(['aptupdate', 'startall', 'stopall', 'migrateall', 'qmconfig']);
const left = /^(vzdump|qmrestore|vzrestore|prune|verif|garbage|vnc|spice|term|imgcopy|download|pull)/;

function targetOf(task: TaskEntry): { id: string; name: string } {
  const guest = memory.resources.find((entry) => 'vmid' in entry && String(entry.vmid) === task.id);
  if (guest && 'name' in guest) return { id: guest.id, name: guest.name ?? String(task.id) };
  return { id: nodeId(task.node), name: task.id && /^\d+$/.test(task.id) ? task.id : task.node };
}

const reasonOf = (status: string) =>
  status === 'unexpected status'
    ? 'Interrupted'
    : status.replace(/^(command '.*?' failed|unexpected status): /, '').slice(0, 400);

export function eventOf(task: TaskEntry): Event | undefined {
  if (left.test(task.type) || !task.status) return undefined;
  const failed = !isGood(task.status);
  const [name, type] = words[task.type] ?? [task.type, 'other' as const];
  if (!failed && (routine.has(task.type) || !words[task.type])) return undefined;
  const target = targetOf(task);
  return {
    id: task.upid,
    name: failed ? `${name} ${target.name} failed` : `${name} ${target.name}`,
    machine: target.id,
    at: task.starttime * 1000,
    endedAt: task.endtime ? task.endtime * 1000 : undefined,
    type,
    level: failed ? 'look' : 'info',
    ...(failed ? { reason: reasonOf(task.status) } : {}),
  };
}

export async function collectEvents(lab: ProxmoxLab) {
  await ready(lab);
  const since = Math.floor(Date.now() / 1000) - DAYS * 86_400;
  const lists = await inGroups(onlineNodes(), 4, (node) =>
    readIfAllowed<TaskEntry[]>(lab, `/nodes/${node}/tasks`, { since, limit: MOST }),
  );
  const tasks = new Map(lists.flatMap((list) => list ?? []).map((task) => [task.upid, task]));
  return { event: [...tasks.values()].map(eventOf).filter((entry) => entry !== undefined) };
}
