import { type Disk, type Health, some } from './facts.ts';

export interface Smart {
  disk: string;
  asleep: boolean;
  state?: Health;
  problem?: string;
  temperature?: number;
  runtime?: number;
  lifeLeft?: number;
  written?: number;
  badSectors?: number;
  model?: string;
  serial?: string;
  size?: number;
  type?: Disk['type'];
}

interface Attribute {
  id: number;
  name: string;
  value: number;
  when_failed?: string;
  raw: { value: number };
}
interface Answer {
  smartctl?: { messages?: { string: string }[] };
  smart_status?: { passed?: boolean };
  nvme_smart_health_information_log?: Record<
    'media_errors' | 'percentage_used' | 'critical_warning' | 'data_units_written',
    number
  >;
  ata_smart_attributes?: { table?: Attribute[] };
  endurance_used?: { current_percent?: number };
  temperature?: { current?: number };
  power_on_time?: { hours?: number };
  rotation_rate?: number;
  model_name?: string;
  scsi_model_name?: string;
  serial_number?: string;
  user_capacity?: { bytes?: number };
  nvme_total_capacity?: number;
}
const HOUR = 3_600_000;
const wearNames =
  /^(SSD_Life_Left|Media_Wearout_Indicator|Percent_Lifetime_Remain|Wear_Leveling_Count|Remaining_Lifetime_Perc|Percent_Life_Remaining|Available_Reservd_Space_Life)$/;

function writtenOf(table: Attribute[]): number | undefined {
  const found = table.find(({ id, name }) => id === 241 || /^(Total_LBAs_Written|Host_Writes_32MiB)$/.test(name));
  if (!found) return undefined;
  const { name, raw } = found;
  if (/32MiB/.test(name)) return raw.value * 32 * 2 ** 20;
  if (/GiB/.test(name)) return raw.value * 2 ** 30;
  if (/GB/.test(name)) return raw.value * 1e9;
  return /LBA/.test(name) ? raw.value * 512 : undefined;
}

function readOne(disk: string, text: string): Smart | undefined {
  const at = text.indexOf('{');
  if (at < 0) return /STANDBY|SLEEP/.test(text) ? { disk, asleep: true } : undefined;
  let data: Answer;
  try {
    data = JSON.parse(text.slice(at, text.lastIndexOf('}') + 1)) as Answer;
  } catch {
    return undefined;
  }
  const messages = (data.smartctl?.messages ?? []).map((message) => message.string).join('\n');
  if (/STANDBY|SLEEP/.test(messages)) return { disk, asleep: true };
  const passed = data.smart_status?.passed;
  const log = data.nvme_smart_health_information_log;
  const table = data.ata_smart_attributes?.table ?? [];
  if (passed === undefined && !log && table.length === 0) return undefined;
  const raw = (id: number) => table.find((one) => one.id === id)?.raw.value ?? 0;
  const pending = raw(197) + raw(198);
  const bad = log ? log.media_errors : table.length > 0 ? raw(5) + raw(197) : undefined;
  const used = data.endurance_used?.current_percent ?? log?.percentage_used;
  const wear = table.find(({ name }) => wearNames.test(name))?.value;
  const warning = (log?.critical_warning ?? 0) !== 0;
  const problem =
    passed === false
      ? 'The disk reports that it will fail'
      : warning
        ? 'The disk reports a warning'
        : pending > 0
          ? `${pending} sectors cannot be read`
          : bad && !log
            ? `${bad} sectors were replaced`
            : undefined;
  return some<Smart>({
    disk,
    asleep: false,
    state: passed === false ? 'failed' : warning || pending > 0 || (bad && !log) ? 'degraded' : 'healthy',
    problem,
    temperature: data.temperature?.current,
    runtime: data.power_on_time?.hours === undefined ? undefined : data.power_on_time.hours * HOUR,
    lifeLeft: used !== undefined ? Math.max(0, 100 - used) : (data.rotation_rate ?? 0) > 0 ? undefined : wear,
    written: log?.data_units_written === undefined ? writtenOf(table) : log.data_units_written * 512_000,
    badSectors: bad,
    model: data.model_name ?? data.scsi_model_name,
    serial: data.serial_number,
    size: data.user_capacity?.bytes ?? data.nvme_total_capacity,
    type: (data.rotation_rate ?? 0) > 0 ? 'hdd' : data.rotation_rate === 0 || log ? 'ssd' : undefined,
  });
}

export function readSmart(text: string): { missing: boolean; disks: Smart[] } {
  if (text.startsWith('@missing')) return { missing: true, disks: [] };
  const disks = text
    .split(/^@disk /m)
    .slice(1)
    .flatMap((part) => {
      const end = part.indexOf('\n');
      return readOne(part.slice(0, end), part.slice(end + 1)) ?? [];
    });
  return { missing: false, disks };
}
