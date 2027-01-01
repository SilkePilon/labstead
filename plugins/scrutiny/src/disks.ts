import { type Draft, disk } from '@labstead/sdk';
import { type Any, DAY, HOUR, pageAt, timeOf } from '../../_media/api.ts';
import { type Attribute, type Names, problemOf } from './words.ts';

type Disk = Draft<typeof disk>;
interface Device {
  archived?: boolean;
  device_name: string;
  device_protocol?: string;
  device_status: number;
  model_name?: string;
  serial_number?: string;
  rotational_speed?: number;
  capacity?: number;
  label?: string;
  friendly_name?: string;
  host_id?: string;
}
interface Entry {
  device: Device;
  smart?: { collector_date?: string; temp?: number | null; power_on_hours?: number } | null;
}
interface Details {
  data: { smart_results?: { attrs?: Record<string, Attribute>; total_bytes_written?: number }[] | null };
  metadata?: Names | null;
}
type Measured = Pick<Disk, 'lifeLeft' | 'written' | 'badSectors' | 'problem'>;

const FAILED_SMART = 1;
const FAILED_SCRUTINY = 2;
const BOTH = FAILED_SMART | FAILED_SCRUTINY;
const OLD = 3 * DAY;
const LIVE = HOUR;
const AT_ONCE = 4;
const NVME_UNIT = 512_000;
const wearIds = ['231', '233', '177', '202'];
const wearNames =
  /^(SSD_Life_Left|Media_Wearout_Indicator|Percent_Lifetime_Remain|Wear_Leveling_Count|Remaining_Lifetime_Perc|Percent_Life_Remaining|Available_Reservd_Space_Life)$/;

const read = new Map<string, { at: string; measured: Measured }>();
let limits: { at: number; threshold: number } | undefined;

export async function readSummary(lab: Any): Promise<Record<string, Entry>> {
  const answer = await lab.get<{ data?: { summary?: Record<string, Entry> | null } }>('/api/summary');
  if (answer?.data?.summary === undefined) throw new Error('There is no Scrutiny at this address');
  return answer.data.summary ?? {};
}

async function readThreshold(lab: Any): Promise<number> {
  if (limits && Date.now() - limits.at < HOUR) return limits.threshold;
  const answer = await lab.get<{ settings?: { metrics?: { status_threshold?: number } } }>('/api/settings');
  limits = { at: Date.now(), threshold: answer.settings?.metrics?.status_threshold || BOTH };
  return limits.threshold;
}

const percent = (value: number | undefined) =>
  value === undefined ? undefined : Math.min(100, Math.max(0, Math.round(value)));

export function lifeOf(attributes: Record<string, Attribute>, device: Device): number | undefined {
  const used = attributes.percentage_used?.value ?? attributes.devstat_7_8?.raw_value;
  if (used !== undefined) return percent(100 - used);
  if ((device.rotational_speed ?? 0) > 0 || device.device_protocol !== 'ATA') return undefined;
  const named = Object.values(attributes).find(({ name }) => name && wearNames.test(name));
  const found = named ?? wearIds.map((id) => attributes[id]).find((one) => one && !one.name);
  return percent(found?.value);
}

async function measure(lab: Any, id: string, device: Device): Promise<Measured> {
  const { data, metadata } = await lab.get<Details>(`/api/device/${encodeURIComponent(id)}/details`, {
    query: { duration_key: 'week' },
  });
  const latest = data.smart_results?.[0];
  const attributes = latest?.attrs ?? {};
  const units = attributes.data_units_written?.value;
  const replaced = attributes['5']?.raw_value;
  return {
    lifeLeft: lifeOf(attributes, device),
    written: latest?.total_bytes_written ?? (units === undefined ? undefined : units * NVME_UNIT),
    badSectors:
      attributes.media_errors?.value ??
      attributes.scsi_grown_defect_list?.value ??
      (replaced === undefined ? undefined : replaced + (attributes['197']?.raw_value ?? 0)),
    problem: problemOf(attributes, metadata ?? {}),
  };
}

async function measureAll(lab: Any, entries: [string, Entry][]) {
  const changed = entries.filter(
    ([id, { smart }]) => smart?.collector_date && read.get(id)?.at !== smart.collector_date,
  );
  for (let start = 0; start < changed.length; start += AT_ONCE)
    await Promise.all(
      changed.slice(start, start + AT_ONCE).map(async ([id, { device, smart }]) => {
        read.set(id, { at: smart!.collector_date!, measured: await measure(lab, id, device) });
      }),
    );
  for (const id of read.keys()) if (!entries.some(([known]) => known === id)) read.delete(id);
}

async function warmElsewhere(lab: Any): Promise<Set<string>> {
  const own = lab.connection.id;
  const known = await lab.items(disk);
  return new Set(
    known
      .filter(({ from, temperature }) => temperature !== undefined && from.some(({ connection }) => connection !== own))
      .flatMap(({ from }) => from.filter(({ connection }) => connection === own).map(({ id }) => id)),
  );
}

const typeOf = ({ rotational_speed: speed = 0, device_protocol: protocol }: Device): Disk['type'] => {
  if (speed > 0) return 'hdd';
  if (protocol === 'eMMC') return 'card';
  return protocol === 'NVMe' || protocol === 'ATA' ? 'ssd' : undefined;
};

export function stateOf(status: number, threshold: number): Disk['state'] {
  const failed = status & threshold & BOTH;
  if (failed & FAILED_SMART) return 'failed';
  return failed ? 'degraded' : 'healthy';
}

export async function collectDisks(lab: Any): Promise<{ disk: Disk[] }> {
  const [summary, threshold, warm] = await Promise.all([readSummary(lab), readThreshold(lab), warmElsewhere(lab)]);
  const entries = Object.entries(summary).filter(([, { device }]) => !device.archived);
  await measureAll(lab, entries);
  const now = Date.now();
  return {
    disk: entries.map(([id, { device, smart }]): Disk => {
      const at = timeOf(smart?.collector_date);
      const age = at === undefined ? Number.POSITIVE_INFINITY : now - at;
      const model = device.model_name?.replaceAll('_', ' ').trim() || undefined;
      const state = smart ? stateOf(device.device_status, threshold) : undefined;
      const { problem, ...measured } = read.get(id)?.measured ?? {};
      const isBroken = state === 'failed' || state === 'degraded';
      const reason = isBroken
        ? (problem ?? 'The disk reports that it will fail')
        : smart && age > OLD
          ? `Last measured ${Math.floor(age / DAY)} days ago`
          : undefined;
      const isCurrent = age < OLD && (age < LIVE || !warm.has(id));
      return {
        id,
        name: device.friendly_name || device.label || model || device.device_name,
        link: pageAt(lab, `/web/device/${encodeURIComponent(id)}`),
        machine: device.host_id || undefined,
        state,
        problem: reason,
        type: typeOf(device),
        size: device.capacity || undefined,
        model,
        path: device.device_name ? `/dev/${device.device_name.replace(/^\/dev\//, '')}` : undefined,
        serial: device.serial_number || undefined,
        temperature: isCurrent ? smart?.temp || undefined : undefined,
        runtime: smart?.power_on_hours ? smart.power_on_hours * HOUR : undefined,
        ...measured,
      };
    }),
  };
}
