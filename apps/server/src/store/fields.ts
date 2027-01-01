import type { StoreField } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Around } from './around.ts';
import { mainOf } from './around.ts';
import { type StoreEntry, textsOf, used } from './format.ts';
import { randomText } from './random.ts';
import type { Target } from './targets.ts';

export const PORT = 'port';
export const DATA = 'data';
export const ADDRESS = 'address';
export const ZONE = 'zone';
export const USER = 'user';
export const GROUP = 'group';
export const openField = (id: string) => `open-${id}`;
export const folderField = (id: string) => `folder-${id}`;
export const deviceField = (id: string) => `device-${id}`;
export const askField = (id: string) => `ask-${id}`;
export const secretField = (id: string) => `secret-${id}`;

const uses = (entry: StoreEntry, kind: string) =>
  Object.values(entry.services)
    .flatMap(textsOf)
    .some((text) => used(text).some((one) => one.kind === kind));

export const firstPort = (entry: StoreEntry): number | undefined => {
  const { web } = mainOf(entry);
  return entry.port ?? (web !== undefined && web < 1024 ? web + 8000 : web);
};

export const createFields = (core: Core, around: Around) => {
  const freePort = (wanted: number, taken: Set<number>) => {
    let port = wanted;
    while (taken.has(port)) port++;
    taken.add(port);
    return String(port);
  };
  return {
    async list(entry: StoreEntry, target: Target): Promise<StoreField[]> {
      const { connection, publishes } = target;
      const taken = new Set([...around.ports(connection).keys(), ...around.claimed(connection).keys()]);
      const fields: StoreField[] = [];
      const services = Object.values(entry.services);
      const onHost = mainOf(entry).network === 'host';
      for (const [id, { label, what, type, choices, default: first, optional }] of Object.entries(entry.ask))
        fields.push({ id: askField(id), label, type, choices, default: first, optional, note: what });
      for (const [id, { label, what, ...shape }] of Object.entries(entry.secrets))
        if (label)
          fields.push({
            ...{ id: secretField(id), label, type: 'secret', default: randomText(shape), optional: false },
            note: what,
          });
      for (const [id, { label, what, like }] of Object.entries(entry.folders))
        fields.push({
          ...{ id: folderField(id), label, type: 'folder', default: around.folder(like, connection) },
          ...{ optional: false, note: what },
        });
      for (const [id, { label, what, path, optional }] of Object.entries(entry.devices))
        fields.push(
          optional
            ? { id: deviceField(id), label, type: 'flag', default: 'false', optional, note: what ?? path }
            : { id: deviceField(id), label, type: 'text', default: path, optional, note: what },
        );
      const first = firstPort(entry);
      if (publishes && !onHost && first !== undefined)
        fields.push({ id: PORT, label: 'Port', type: 'port', default: freePort(first, taken), optional: false });
      for (const service of services)
        for (const [id, { port, label, fixed }] of Object.entries(service.open))
          if (!fixed && service.network !== 'host')
            fields.push({ id: openField(id), label, type: 'port', default: freePort(port, taken), optional: false });
      if (uses(entry, 'address') || uses(entry, 'host'))
        fields.push({
          ...{ id: ADDRESS, label: 'Address', type: 'text', default: '', optional: true },
          note: entry.address?.what ?? 'Left empty, the address of the machine and the port are used',
        });
      if (publishes && services.some(({ data }) => Object.keys(data).length > 0))
        fields.push({
          ...{ id: DATA, label: 'Data folder', type: 'folder', default: '', optional: true },
          note: 'Left empty, the data is stored next to that of the other apps',
        });
      const person = uses(entry, 'user') || uses(entry, 'group');
      const near = person ? await around.variables(connection, ['PUID', 'PGID']) : {};
      if (person)
        fields.push(
          { id: USER, label: 'User ID', type: 'text', default: near.PUID ?? '1000', optional: false },
          { id: GROUP, label: 'Group ID', type: 'text', default: near.PGID ?? near.PUID ?? '1000', optional: false },
        );
      if (uses(entry, 'zone'))
        fields.push({
          ...{ id: ZONE, label: 'Time zone', type: 'text', default: core.settings.get().units.timeZone },
          optional: false,
        });
      return fields.map((field) =>
        Object.fromEntries(Object.entries(field).filter(([, one]) => one !== undefined)),
      ) as unknown as StoreField[];
    },
  };
};
export type Fields = ReturnType<typeof createFields>;

const rules: Partial<Record<StoreField['type'], [RegExp, string]>> = {
  port: [/^([1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5])$/, 'Use a number from 1 to 65535'],
  folder: [/^\/(?!.*(^|\/)\.\.(\/|$))[^:\n]*$/, 'Use a full path that starts with /'],
  flag: [/^(true|false)$/, 'Use true or false'],
  text: [/^[^\n\r]*$/, 'Use one line'],
  secret: [/^[^\n\r]*$/, 'Use one line'],
};

export const readValues = (fields: StoreField[], given: Record<string, string>): Record<string, string> => {
  const faults: Record<string, string> = {};
  const values: Record<string, string> = {};
  for (const { id, type, optional, choices, default: first = '' } of fields) {
    const value = (Object.hasOwn(given, id) ? given[id]! : first).trim();
    const [rule, text] = id === USER || id === GROUP ? [/^\d{1,9}$/, 'Use a number'] : (rules[type] ?? []);
    if (!value && !optional) faults[id] = 'Required';
    else if (value && rule && !rule.test(value)) faults[id] = text!;
    else if (type === 'choice' && !choices?.includes(value)) faults[id] = 'Choose one of the options';
    values[id] = value;
  }
  const [name] = Object.keys(faults);
  if (name) {
    const label = fields.find(({ id }) => id === name)!.label;
    throw new Problem(422, 'input', `${label}: ${faults[name]}`, { fields: faults });
  }
  return values;
};
