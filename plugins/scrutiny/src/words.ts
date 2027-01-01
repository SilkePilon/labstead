import { many } from '../../_media/api.ts';

export interface Attribute {
  attribute_id: number | string;
  value: number;
  raw_value?: number;
  transformed_value?: number;
  status: number;
  name?: string;
}
export type Names = Record<string, { display_name?: string } | undefined>;

const WARNING = 2;
const FAILED_SMART = 1;
const MOST_REASONS = 2;
const PACKED = 1_000_000;

const counted: Record<string, [one: string, more: string]> = {
  '197': ['sector cannot be read', 'sectors cannot be read'],
  '198': ['sector cannot be read', 'sectors cannot be read'],
  '5': ['sector was replaced', 'sectors were replaced'],
  media_errors: ['damaged block', 'damaged blocks'],
  scsi_grown_defect_list: ['new defect', 'new defects'],
  '187': ['error could not be corrected', 'errors could not be corrected'],
  read_total_uncorrected_errors: ['read error could not be corrected', 'read errors could not be corrected'],
  write_total_uncorrected_errors: ['write error could not be corrected', 'write errors could not be corrected'],
  '196': ['sector was moved', 'sectors were moved'],
  '199': ['transfer error, check the cable', 'transfer errors, check the cable'],
  '188': ['command timed out', 'commands timed out'],
  num_err_log_entries: ['error in the log of the disk', 'errors in the log of the disk'],
};
const plain: Record<string, string> = {
  critical_warning: 'The disk reports a warning',
  available_spare: 'Few spare blocks left',
  percentage_used: 'Write endurance used up',
  '10': 'The motor starts with difficulty',
  '184': 'Data was damaged inside the disk',
};
const order = [...Object.keys(plain), ...Object.keys(counted)];
const placeOf = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);

const numberOf = ({ raw_value, transformed_value, value }: Attribute) =>
  transformed_value || (raw_value === undefined ? value : raw_value);

function reasonOf(id: string, attribute: Attribute, names: Names): string {
  const known = plain[id];
  if (known) return known;
  const words = counted[id];
  const count = numberOf(attribute);
  if (words && count > 0 && count < PACKED) return many(count, ...words);
  const name = names[id]?.display_name ?? attribute.name?.replaceAll('_', ' ') ?? `SMART value ${id}`;
  return `${name} is outside its limits`;
}

export function problemOf(attributes: Record<string, Attribute>, names: Names): string | undefined {
  const failing = Object.entries(attributes)
    .filter(([, { status }]) => (status & ~WARNING & 7) !== 0)
    .sort(([a, one], [b, two]) => (two.status & FAILED_SMART) - (one.status & FAILED_SMART) || placeOf(a) - placeOf(b));
  const reasons = [...new Set(failing.map(([id, attribute]) => reasonOf(id, attribute, names)))];
  return reasons.slice(0, MOST_REASONS).join(', ') || undefined;
}
