import type { FileFault, Settings, SettingsPatch } from '@labstead/protocol';
import { limits } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import type { Core, FileSection } from '../../core.ts';
import { messageOf } from '../../problem.ts';
import { knownZone } from '../defaults.ts';
import { amount, color, type Field, flag, hours, list, one, orOff, text } from './fields.ts';

type Path = [keyof Settings] | [keyof Settings, string];
type Group = Record<string, [path: Path, field: Field]>;

const zone: Field<string> = {
  write: (value) => value,
  read(value) {
    if (typeof value !== 'string' || !knownZone(value)) throw new Error('Use a time zone like Europe/Amsterdam');
    return value;
  },
};
const limit = (id: string, low: number, high: number): [Path, Field] => [['limits', id], orOff(amount(low, high))];
const units: Group = {
  temperature: [['units', 'temperature'], one({ celsius: 'celsius', fahrenheit: 'fahrenheit' })],
  time: [['units', 'clock'], one({ '24-hour': 24, '12-hour': 12 })],
  time_zone: [['units', 'timeZone'], zone],
  currency: [['units', 'currency'], text(4)],
  energy_price: [['units', 'energyPrice'], amount(0, 1000)],
};
const look: Group = {
  accent: [['look', 'accent'], color],
  background: [['look', 'ground'], one({ glow: 'glow', soft: 'soft', off: 'plain' })],
  health_light: [['look', 'health'], flag],
  size: [['look', 'size'], one({ '90': 90, '100': 100, '110': 110, '125': 125 })],
  corners: [['look', 'corners'], one({ round: 'round', small: 'small', none: 'none' })],
  motion: [['look', 'motion'], flag],
};
const assistant: Group = {
  state: [['assistant', 'on'], flag],
  model: [['assistant', 'model'], orOff(text(120))],
  fast_model: [['assistant', 'fast'], orOff(text(120))],
  access: [['assistant', 'mode'], one({ 'read only': 'read', 'require approval': 'ask', 'full access': 'full' })],
  investigate: [['assistant', 'investigate'], flag],
  monthly_limit: [['assistant', 'budget'], orOff(amount(0, 100_000))],
};
const attention: Group = {
  disk_above: limit('disk', 50, 99),
  memory_above: limit('memory', 50, 99),
  temperature_above: limit('heat', 40, 110),
  restarts_above: limit('restarts', 0, 100),
  volume_full_within: limit('full', 0, 52),
  unused_data_above: limit('waste', 0, 100_000),
  unused_after: limit('unused', 0, 365),
  disk_life_below: limit('diskLife', 0, 100),
  disk_temperature_above: limit('diskHeat', 30, 110),
  volume_above: limit('volume', 50, 99),
  quota_above: limit('quota', 10, 100),
  battery_below: limit('battery', 0, 100),
  certificate_within: limit('certificate', 0, 90),
  failed_jobs: [['alerts', 'jobs'], flag],
  updates: [['alerts', 'updates'], flag],
  quiet_hours: [['alerts', 'quiet'], orOff(hours)],
};
const single: Record<string, [Path, Field]> = {
  metrics: [['metrics'], flag],
  website_icons: [['icons'], flag],
  name: [['name'], text(30)],
  save_changes: [['save'], one({ 'pull request': 'pull', commit: 'commit', directly: 'direct' })],
};

const at = (settings: Settings, [group, key]: Path): unknown => {
  const value = settings[group];
  return key === undefined ? value : (value as Record<string, unknown>)[key];
};
const put = (patch: Record<string, unknown>, [group, key]: Path, value: unknown) => {
  if (key === undefined) patch[group] = value;
  else patch[group] = { ...(patch[group] as object), [key]: value };
};
const show = (value: Json) => (typeof value === 'string' ? value : JSON.stringify(value));

export const generalSections = (core: Core, save: (patch: SettingsPatch) => void): FileSection[] => {
  const channels = () => [
    'push',
    ...core.plugins.providers('notifier').flatMap(({ plugin, connection }) => [plugin, connection]),
  ];
  const sendTo: [Path, Field] = [['alerts', 'channels'], list(channels, 'channel')];
  const now = () => core.settings.get();

  const write = (group: Group) =>
    Object.fromEntries(Object.entries(group).map(([key, [path, field]]) => [key, field.write(at(now(), path))]));
  const read = (
    key: string,
    group: Group,
    value: Json | undefined,
    line: (...path: string[]) => number,
    more?: (name: string, value: Json) => [Path, Field] | undefined,
  ) => {
    const faults: FileFault[] = [];
    const changes: string[] = [];
    const patch: SettingsPatch = {};
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) {
      faults.push({ line: line(key), text: `Expected settings below “${key}”` });
    } else {
      for (const [name, one] of Object.entries(value ?? {})) {
        const known = Object.hasOwn(group, name) ? group[name] : more?.(name, one!);
        if (!known) faults.push({ line: line(key, name), text: `Unknown setting “${name}”` });
        else take(known, one!, name, line(key, name));
      }
    }
    function take([path, field]: [Path, Field], one: Json, name: string, where: number) {
      try {
        const next = field.read(one);
        const before = field.write(at(now(), path));
        if (JSON.stringify(field.write(next)) === JSON.stringify(before)) return;
        put(patch, path, next);
        changes.push(`${name}: ${show(before)} to ${show(field.write(next))}`);
      } catch (error) {
        faults.push({ line: where, text: messageOf(error) });
      }
    }
    return { faults, changes, patch, take };
  };
  const finish = ({ faults, changes, patch }: ReturnType<typeof read>) => ({
    faults,
    changes,
    apply: () => {
      if (changes.length) save(patch);
    },
  });
  const grouped = (key: string, group: Group): FileSection => ({
    key,
    write: () => write(group),
    read: (value, line) => finish(read(key, group, value, line)),
  });
  const extraLimits = () => Object.keys(now().limits).filter((id) => !Object.hasOwn(limits, id));
  const extra = (name: string): [Path, Field] | undefined =>
    name === 'send_to'
      ? sendTo
      : extraLimits().includes(name)
        ? [['limits', name], orOff(amount(-1e9, 1e9))]
        : undefined;

  return [
    ...Object.entries(single).map(
      ([key, known]): FileSection => ({
        key,
        write: () => known[1].write(at(now(), known[0])),
        read(value, line) {
          const empty = read(key, {}, undefined, line);
          if (value !== undefined) empty.take(known, value, key, line(key));
          return finish(empty);
        },
      }),
    ),
    {
      key: 'assistant',
      write() {
        const { on, ...rest } = now().assistant;
        const plain =
          rest.model === null && rest.fast === null && rest.mode === 'ask' && !rest.investigate && rest.budget === null;
        return !on || plain ? flag.write(on) : write(assistant);
      },
      read(value, line) {
        if (typeof value === 'object' || value === undefined) return finish(read('assistant', assistant, value, line));
        const short = read('assistant', {}, undefined, line);
        short.take(assistant.state!, value, 'assistant', line('assistant'));
        return finish(short);
      },
    },
    grouped('units', units),
    grouped('look', look),
    {
      key: 'attention',
      write: () => ({
        ...write(attention),
        ...Object.fromEntries(extraLimits().map((id) => [id, extra(id)![1].write(now().limits[id])])),
        send_to: sendTo[1].write(now().alerts.channels),
      }),
      read: (value, line) => finish(read('attention', attention, value, line, extra)),
    },
  ];
};
