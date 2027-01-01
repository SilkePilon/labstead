import type { Draft, disk } from '@labstead/sdk';
import { readIfAllowed } from './api.ts';
import { inGroups } from './groups.ts';
import type { ProxmoxLab } from './options.ts';
import { nodeId } from './places.ts';

interface Listed {
  devpath: string;
  by_id_link?: string;
  model?: string;
  vendor?: string;
  serial?: string;
  wwn?: string;
  size?: number;
  type?: string;
  health?: string;
  wearout?: number | string;
}
interface Attribute {
  id: string;
  name: string;
  raw: string;
}
interface Smart {
  health?: string;
  attributes?: Attribute[];
  text?: string;
  wearout?: number;
}

const HOUR = 3_600_000;
const SPINNING_EVERY = 12 * HOUR;
const NVME_UNIT = 512_000;
const SECTOR = 512;
const types: Record<string, 'ssd' | 'hdd' | 'usb'> = { nvme: 'ssd', ssd: 'ssd', hdd: 'hdd', usb: 'usb' };

const spinning = new Map<string, { at: number; smart: Smart }>();

const firstNumber = (text: string | undefined) => {
  const found = /\d[\d,.]*/.exec(text ?? '')?.[0].replaceAll(',', '');
  return found === undefined ? undefined : Number(found);
};
const lineOf = (text: string, name: string) => firstNumber(new RegExp(`^${name}:\\s*(.*)$`, 'im').exec(text)?.[1]);

type Health = Pick<
  Draft<typeof disk>,
  'state' | 'problem' | 'temperature' | 'runtime' | 'written' | 'badSectors' | 'lifeLeft'
>;

function measured({ attributes = [], text = '' }: Smart): Omit<Health, 'state'> {
  const raw = (...ids: number[]) =>
    firstNumber(ids.map((id) => attributes.find((entry) => Number(entry.id) === id)?.raw).find(Boolean));
  const lbas = attributes.find(({ name }) => name === 'Total_LBAs_Written')?.raw;
  const units = lineOf(text, 'Data Units Written');
  const hours = raw(9) ?? lineOf(text, 'Power On Hours');
  const written = units === undefined ? firstNumber(lbas) : units;
  return {
    temperature: raw(194, 190) ?? lineOf(text, 'Temperature') ?? lineOf(text, 'Current Drive Temperature'),
    ...(hours === undefined ? {} : { runtime: hours * HOUR }),
    ...(written === undefined ? {} : { written: written * (units === undefined ? SECTOR : NVME_UNIT) }),
    ...(attributes.length > 0 ? { badSectors: (raw(5) ?? 0) + (raw(197) ?? 0) } : {}),
  };
}

export function healthOf(listed: Listed, smart: Smart = {}): Health {
  const facts = measured(smart);
  const wear = smart.wearout ?? listed.wearout;
  const lifeLeft = typeof wear === 'number' ? Math.min(100, Math.max(0, wear)) : undefined;
  const told = smart.health ?? listed.health ?? 'UNKNOWN';
  const more = { ...facts, ...(lifeLeft === undefined ? {} : { lifeLeft }) };
  if (/^(FAIL|BAD)/i.test(told)) return { state: 'failed', problem: 'The health check of the disk failed', ...more };
  if (facts.badSectors) return { state: 'degraded', problem: `${facts.badSectors} bad sectors`, ...more };
  return { state: 'healthy', ...more };
}

const smartOf = (lab: ProxmoxLab, node: string, { devpath }: Listed) =>
  readIfAllowed<Smart>(lab, `/nodes/${node}/disks/smart`, { disk: devpath }, '15s');

async function healthFor(lab: ProxmoxLab, node: string, listed: Listed): Promise<Smart | undefined> {
  if (listed.type !== 'hdd') return smartOf(lab, node, listed);
  const key = `${node} ${listed.devpath}`;
  const known = spinning.get(key);
  if (known && Date.now() - known.at < SPINNING_EVERY) return known.smart;
  const smart = await smartOf(lab, node, listed);
  if (smart) spinning.set(key, { at: Date.now(), smart });
  return smart;
}

export const diskId = (node: string, { serial, devpath }: Listed) =>
  `disk/${node}/${serial && serial !== 'unknown' ? serial : devpath}`;

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function isOn({ devpath, by_id_link, serial, wwn }: Listed, path: string): boolean {
  if (path === devpath || path === by_id_link) return true;
  if (new RegExp(`^${literal(devpath)}p?\\d+$`).test(path)) return true;
  const names = [serial === 'unknown' ? undefined : serial?.replaceAll(' ', '_'), wwn];
  return names.some((name) => name && new RegExp(`[-_]${literal(name)}(_\\d+)?(-part\\d+)?$`).test(path));
}

export async function disksOfNode(
  lab: ProxmoxLab,
  node: string,
): Promise<{ disks: Draft<typeof disk>[]; idOf: (path: string) => string | undefined }> {
  const listed = (await readIfAllowed<Listed[]>(lab, `/nodes/${node}/disks/list`, { skipsmart: 1 }, '30s')) ?? [];
  const disks = await inGroups(listed, 2, async (one): Promise<Draft<typeof disk>> => {
    const smart = await healthFor(lab, node, one);
    const serial = one.serial && one.serial !== 'unknown' ? one.serial : undefined;
    const model = (one.model ?? '').replaceAll('_', ' ').trim();
    const named = model !== '' && model.toLowerCase() !== 'unknown';
    return {
      id: diskId(node, one),
      name: named ? model : one.devpath,
      machine: nodeId(node),
      ...healthOf(one, smart),
      type: types[one.type ?? ''],
      size: one.size,
      ...(named ? { model } : {}),
      path: one.devpath,
      serial,
    };
  });
  const findDisk = (path: string) => listed.find((one) => isOn(one, path));
  return {
    disks,
    idOf: (path) => {
      const found = findDisk(path);
      return found && diskId(node, found);
    },
  };
}
