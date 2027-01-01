import type { Draft, disk } from '@labstead/sdk';
import { type Any, HOUR, pageAt } from '../../_media/api.ts';
import { type Attribute, problemOf } from '../../scrutiny/src/words.ts';
import { readRecords } from './api.ts';

interface Found {
  n: string;
  id?: number;
  v?: number;
  rv?: number;
  wf?: string;
}
interface Device {
  id: string;
  system: string;
  name: string;
  model?: string;
  state?: string;
  capacity?: number;
  temp?: number;
  serial?: string;
  type?: string;
  hours?: number;
  attributes?: Found[] | null;
}
const NVME_UNIT = 512_000;
const FAILED = 1;
const SUSPICIOUS = 4;
const sectors = new Set([5, 197, 198]);
const wearNames =
  /^(SSD_Life_Left|Media_Wearout_Indicator|Percent_Lifetime_Remain|Wear_Leveling_Count|Remaining_Lifetime_Perc|Percent_Life_Remaining)$/;

const statusOf = ({ id, n, rv = 0, wf }: Found) => {
  if (wf === 'now') return FAILED;
  return rv > 0 && (sectors.has(id ?? 0) || n === 'CriticalWarning') ? SUSPICIOUS : 0;
};
const keyOf = ({ id, n }: Found) => (n === 'CriticalWarning' ? 'critical_warning' : String(id ?? n));

export function diskOf(lab: Any, one: Device): Draft<typeof disk> {
  const attributes = one.attributes ?? [];
  const raw = (name: string | number) =>
    attributes.find(({ id, n }) => (typeof name === 'number' ? id === name : n === name))?.rv;
  const values = Object.fromEntries(
    attributes.map((found): [string, Attribute] => [
      keyOf(found),
      {
        attribute_id: found.id ?? found.n,
        name: found.n,
        value: found.v ?? 0,
        raw_value: found.rv,
        status: statusOf(found),
      },
    ]),
  );
  const isFailed = one.state === 'FAILED';
  const suspicious = Object.values(values).some(({ status }) => status !== 0);
  const isKnown = one.state === 'PASSED' || isFailed;
  const used = raw('PercentageUsed');
  const units = raw('DataUnitsWritten');
  const isNvme = one.type === 'nvme';
  const replaced = raw(5);
  const wear = attributes.find(({ n }) => wearNames.test(n))?.v;
  return {
    id: one.id,
    name: one.model || one.name,
    machine: one.system,
    link: pageAt(lab, `/system/${encodeURIComponent(one.system)}`),
    state: isFailed ? 'failed' : suspicious ? 'degraded' : isKnown ? 'healthy' : undefined,
    problem: problemOf(values, {}) ?? (isFailed ? 'The disk reports that it will fail' : undefined),
    type: isNvme || wear !== undefined ? 'ssd' : undefined,
    size: one.capacity || undefined,
    temperature: one.temp || undefined,
    runtime: one.hours ? one.hours * HOUR : undefined,
    lifeLeft: used === undefined ? wear : Math.max(0, 100 - used),
    written: units === undefined ? undefined : units * NVME_UNIT,
    badSectors: raw('MediaErrors') ?? (replaced === undefined ? undefined : replaced + (raw(197) ?? 0)),
    model: one.model || undefined,
    path: one.name.startsWith('/') ? one.name : undefined,
    serial: one.serial || undefined,
  };
}

export const collectDisks = async (lab: Any) => ({
  disk: (await readRecords<Device>(lab, 'smart_devices')).map((one) => diskOf(lab, one)),
});
