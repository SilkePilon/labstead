import type { Draft, machine, update } from '@labstead/sdk';
import { momentOf, numberOf, startOf } from '../../_lan/device.ts';
import { command, officialAction, type Row, read, type UnifiLab } from './api.ts';

type Machine = Draft<typeof machine>;
type Update = Draft<typeof update>;
const states: Record<number, Machine['state']> = {
  0: 'offline',
  1: 'online',
  3: 'online',
  4: 'starting',
  5: 'starting',
  6: 'online',
  7: 'starting',
  9: 'offline',
  10: 'offline',
  11: 'offline',
};
const shapes: [pattern: RegExp, shape: Machine['shape']][] = [
  [/^(ugw|udm|uxg|ucg)/, 'router'],
  [/^usw/, 'switch'],
  [/^(uap|ubb|umbb)/, 'accessPoint'],
];
const known = new Map<string, string>();
export const gearName = (mac: string | undefined) => (mac ? known.get(mac.toLowerCase()) : undefined);

const positive = (value: unknown) => {
  const number = numberOf(value);
  return number !== undefined && number > 0 ? number : undefined;
};
const heatOf = (device: Row) => {
  const sensors = (device.temperatures ?? []) as Row[];
  const cpu = sensors.find(({ type, name }) => /cpu/i.test(`${type} ${name}`));
  return positive(cpu?.value) ?? positive(device.general_temperature);
};
const shortVersion = (version: string) => version.split('.').slice(0, 3).join('.');

export function machineOf(device: Row): Machine {
  const state = states[device.state] ?? 'offline';
  const isUp = state === 'online';
  const stats = device['system-stats'] ?? {};
  const load = device.sys_stats ?? {};
  const memorySize = positive(load.mem_total);
  const memory = numberOf(stats.mem);
  const since = numberOf(isUp ? device.start_connected_millis : device.start_disconnected_millis);
  const hasPower = ((device.port_table ?? []) as Row[]).some(({ port_poe: gives }) => gives);
  return {
    id: device.mac,
    name: device.name || device.model,
    state,
    since: since || undefined,
    type: 'physical',
    shape: shapes.find(([pattern]) => pattern.test(device.type))?.[1],
    model: device.model,
    os: 'UniFi',
    osVersion: device.displayable_version ?? (device.version && shortVersion(device.version)),
    ...(isUp && {
      cpu: numberOf(stats.cpu),
      load: numberOf(load.loadavg_1),
      memorySize: memory === undefined ? undefined : memorySize,
      memoryUsed: memorySize && memory !== undefined ? Math.round((memorySize * memory) / 100) : undefined,
      temperature: heatOf(device),
      bootedAt: momentOf(device.startup_timestamp) ?? startOf(device.uptime),
    }),
    macs: [device.mac],
    ips: device.ip ? [device.ip] : undefined,
    cannot: hasPower ? [] : ['cyclePort'],
  };
}

export function updateOf(device: Row): Update[] {
  if (!device.upgradable || !device.upgrade_to_firmware) return [];
  const [old, next] = [String(device.version), String(device.upgrade_to_firmware)];
  const isShort = shortVersion(old) !== shortVersion(next);
  return [
    {
      id: `firmware/${device.mac}`,
      name: device.name || device.model,
      state: device.state === 4 ? 'installing' : 'ready',
      type: 'firmware',
      installed: isShort ? shortVersion(old) : old,
      available: isShort ? shortVersion(next) : next,
      machines: [device.mac],
      needs: ['reboot', 'outage'],
      undo: false,
    },
  ];
}

export async function collectGear(lab: UnifiLab) {
  const devices = (await read(lab, 'stat/device')).filter(({ adopted }) => adopted);
  known.clear();
  for (const { mac, name, model } of devices) known.set(mac, name || model);
  return { machine: devices.map(machineOf), update: devices.flatMap(updateOf) };
}

export async function restart(lab: UnifiLab, mac: string): Promise<void> {
  if (!(await officialAction(lab, mac, 'RESTART'))) await command(lab, 'devmgr', { cmd: 'restart', mac });
  lab.refresh('gear');
}
export async function cyclePort(lab: UnifiLab, mac: string, port: number): Promise<void> {
  if (!(await officialAction(lab, mac, 'POWER_CYCLE', port)))
    await command(lab, 'devmgr', { cmd: 'power-cycle', mac, port_idx: port });
}

const TRIES = 80;
export async function installFirmware(lab: UnifiLab, id: string): Promise<void> {
  const mac = id.replace(/^firmware\//, '');
  const find = async () => (await read(lab, `stat/device/${encodeURIComponent(mac)}`))[0];
  const before = (await find())?.version;
  await command(lab, 'devmgr', { cmd: 'upgrade', mac });
  lab.step('Installing…');
  for (let tries = 0; tries < TRIES; tries++) {
    const now = await find().catch(() => undefined);
    if (now?.state === 1 && now.version !== before) {
      lab.note(`Version ${now.version} runs`);
      lab.refresh('gear');
      return;
    }
    await lab.sleep('10s');
  }
  throw new Error(`The device did not come back with a new version. It was ${before} before`);
}
