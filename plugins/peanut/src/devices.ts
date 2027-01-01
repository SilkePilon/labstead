import { HttpError, type LabOf } from '@labstead/sdk';
import type { Reading } from '../../_ups/reading.ts';
import { readingOf } from '../../_ups/values.ts';

export const fields = {
  address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
  user: { type: 'text', label: 'User', optional: true },
  password: { type: 'secret', label: 'Password', optional: true },
} as const;
export type PeanutLab = LabOf<typeof fields, Record<never, never>>;
type Device = Record<string, string | number>;

const commands = new Map<string, string[]>();
const pathOf = (id: string) => `/api/v1/devices/${encodeURIComponent(id)}`;

export const readDevices = (lab: PeanutLab) => lab.get<Device[]>('/api/v1/devices', { query: { meta: true } });

export const idOf = (device: Device) =>
  String(device['peanut.device_id'] ?? device['device.serial'] ?? device['device.model'] ?? 'ups');

async function commandsOf(lab: PeanutLab, id: string): Promise<string[]> {
  const known = commands.get(id);
  if (known) return known;
  const found = await lab.get<string[]>(`${pathOf(id)}/commands`).catch((error: unknown) => {
    if (error instanceof HttpError) return [];
    throw error;
  });
  commands.set(id, found);
  return found;
}

export async function readUpses(lab: PeanutLab): Promise<Reading[]> {
  const devices = await readDevices(lab);
  return Promise.all(
    devices.map(async (device) => {
      const id = idOf(device);
      const values = Object.fromEntries(Object.entries(device).map(([name, value]) => [name, String(value)]));
      return { id, ...readingOf(id, undefined, values, await commandsOf(lab, id)) };
    }),
  );
}

export const runCommand = (lab: PeanutLab, id: string, command: string) =>
  lab.post(`${pathOf(id)}/command/${encodeURIComponent(command)}`);
