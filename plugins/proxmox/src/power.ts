import { HostError, HttpError, type Item, type machine } from '@labstead/sdk';
import { read, readIfAllowed, write } from './api.ts';
import { loadBasics, ready } from './basics.ts';
import { memory, nodeOf } from './memory.ts';
import { chooseTarget, moveGuest } from './move.ts';
import type { ProxmoxLab } from './options.ts';
import { type Guest, guestId, isGuest, ownId, readPlace } from './places.ts';
import type { GuestEntry } from './shapes.ts';
import { follow } from './tasks.ts';

type Machine = Item<typeof machine>;
type Command = 'start' | 'shutdown' | 'stop' | 'reboot' | 'suspend' | 'resume';

const LAG = 20_000;
const OWN_START = '5s';
const SHUTDOWN_SECONDS = 180;
const BACK_WITHIN = 15 * 60_000;

export const guestPath = (guest: Guest) => `/nodes/${nodeOf(guest.vmid)}/${guest.type}/${guest.vmid}`;

const expect = (id: string, state: 'online' | 'stopped') => memory.expected.set(id, { state, until: Date.now() + LAG });

async function command(lab: ProxmoxLab, guest: Guest, name: Command): Promise<void> {
  const params = name === 'shutdown' || name === 'reboot' ? { timeout: SHUTDOWN_SECONDS } : {};
  await follow(lab, await write(lab, 'POST', `${guestPath(guest)}/status/${name}`, params));
}

async function wake(lab: ProxmoxLab, node: string): Promise<void> {
  const card = await write(lab, 'POST', `/nodes/${node}/wakeonlan`).catch((error: unknown) => {
    if (!(error instanceof HttpError) || !/No wake on LAN MAC/i.test(error.message)) throw error;
    throw new HostError(
      'input',
      `Set the Wake on LAN address of ${node} in Proxmox VE first, under Options of the node`,
    );
  });
  lab.step(`Sent a wake signal to ${card}`);
}

export async function start(lab: ProxmoxLab, item: Machine): Promise<void> {
  await ready(lab);
  const id = ownId(item, lab.connection.id);
  const place = readPlace(id);
  if (!isGuest(place)) return wake(lab, place.node);
  await command(lab, place, 'start');
  expect(id, 'online');
  lab.refresh('state');
}

export async function changeGuest(lab: ProxmoxLab, item: Machine, name: Command): Promise<void> {
  await ready(lab);
  const id = ownId(item, lab.connection.id);
  const place = readPlace(id);
  if (!isGuest(place)) throw new HostError('input', 'This only works for virtual and container machines');
  await command(lab, place, name);
  expect(id, name === 'reboot' || name === 'resume' ? 'online' : 'stopped');
  lab.refresh('state');
}

async function runningOn(lab: ProxmoxLab, node: string): Promise<GuestEntry[]> {
  const lists = await Promise.all(
    (['qemu', 'lxc'] as const).map(async (type) => {
      const guests = await read<GuestEntry[]>(lab, `/nodes/${node}/${type}`);
      return guests.map((guest) => ({ ...guest, type, node, id: guestId({ type, vmid: Number(guest.vmid) }) }));
    }),
  );
  return lists.flat().filter(({ status }) => status === 'running');
}

async function emptyNode(lab: ProxmoxLab, node: string): Promise<GuestEntry[]> {
  const stay: GuestEntry[] = [];
  for (const entry of await runningOn(lab, node)) {
    const target = await chooseTarget(lab, entry);
    if (!target) {
      lab.step(`${entry.name} cannot move and is shut down`);
      stay.push(entry);
      continue;
    }
    lab.step(`Moving ${entry.name} to ${target}…`);
    await moveGuest(lab, entry, target);
  }
  return stay;
}

const isBack = async (lab: ProxmoxLab, node: string, bootedBefore: number): Promise<boolean> => {
  try {
    const { uptime } = await read<{ uptime: number }>(lab, `/nodes/${node}/status`, {}, '5s');
    return Date.now() - uptime * 1000 > bootedBefore + 5000 && (await loadBasics(lab)).quorate;
  } catch {
    lab.signal.throwIfAborted();
    return false;
  }
};

async function startAgain(lab: ProxmoxLab, node: string, guests: GuestEntry[]): Promise<void> {
  if (guests.length === 0) return;
  await lab.sleep(OWN_START);
  const running = new Set((await runningOn(lab, node)).map(({ id }) => id));
  for (const guest of guests.filter(({ id }) => !running.has(id))) {
    const path = `/nodes/${node}/${guest.type}/${guest.vmid}/status`;
    const now = await readIfAllowed<{ status: string; lock?: string }>(lab, `${path}/current`);
    if (!now || now.status === 'running' || now.lock) continue;
    lab.step(`Starting ${guest.name}…`);
    await follow(lab, await write(lab, 'POST', `${path}/start`));
    expect(guest.id, 'online');
  }
}

async function makeReady(lab: ProxmoxLab, node: string): Promise<GuestEntry[]> {
  const other = memory.resources.some(
    (entry) => entry.type === 'node' && entry.node !== node && entry.status === 'online',
  );
  const stay = lab.settings.guests === 'move' && other ? await emptyNode(lab, node) : await runningOn(lab, node);
  if (stay.length > 0) lab.step(`Proxmox VE shuts down ${stay.map(({ name }) => name).join(', ')} first`);
  return stay;
}

export async function rebootNode(lab: ProxmoxLab, node: string): Promise<void> {
  const { uptime } = await read<{ uptime: number }>(lab, `/nodes/${node}/status`);
  const bootedBefore = Date.now() - uptime * 1000;
  const guests = await makeReady(lab, node);
  await write(lab, 'POST', `/nodes/${node}/status`, { command: 'reboot' });
  lab.step(`Rebooting ${node}…`);
  const deadline = Date.now() + BACK_WITHIN;
  while (!(await isBack(lab, node, bootedBefore))) {
    if (Date.now() > deadline) throw new HostError('timeout', `${node} did not come back within 15 minutes`);
    await lab.sleep('5s');
  }
  lab.step(`${node} is online`);
  await startAgain(lab, node, guests);
  lab.refresh();
}

export async function reboot(lab: ProxmoxLab, item: Machine): Promise<void> {
  await ready(lab);
  const place = readPlace(ownId(item, lab.connection.id));
  return isGuest(place) ? changeGuest(lab, item, 'reboot') : rebootNode(lab, place.node);
}

export async function shutdown(lab: ProxmoxLab, item: Machine): Promise<void> {
  await ready(lab);
  const place = readPlace(ownId(item, lab.connection.id));
  if (isGuest(place)) return changeGuest(lab, item, 'shutdown');
  await makeReady(lab, place.node);
  await write(lab, 'POST', `/nodes/${place.node}/status`, { command: 'shutdown' });
  lab.step(`Shutting down ${place.node}…`);
}
