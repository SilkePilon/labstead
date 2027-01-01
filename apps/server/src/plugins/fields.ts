import type { PluginEntry } from '@labstead/protocol';
import { HostError } from '@labstead/sdk/runtime';
import { Problem } from '../problem.ts';
import { readFault } from './faults.ts';

const forbidden = [
  /^169\.254\./,
  /^fe80:/i,
  /^\[?fd00:ec2::254/i,
  /^metadata\.google\.internal$/i,
  /^metadata$/i,
  /^100\.100\.100\.200$/,
];

const hostOf = (address: string) => {
  const rest = address
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/, 1)[0]!
    .split('@')
    .pop()!;
  return rest.startsWith('[') ? rest.slice(1).split(']')[0]! : rest.replace(/:\d+$/, '');
};

export interface Split {
  fields: Record<string, string>;
  secrets: Record<string, string>;
}

export const hasMoved = (entry: PluginEntry, before: Split, next: Split): boolean =>
  Object.entries(entry.connect?.fields ?? {}).some(
    ([name, { type }]) =>
      type === 'address' && before.fields[name] !== undefined && before.fields[name] !== next.fields[name],
  );

export function splitFields(entry: PluginEntry, given: Record<string, string>, before: Split | undefined): Split {
  const infos = entry.connect?.fields ?? {};
  const faults: Record<string, string> = {};
  const fields: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const [name, info] of Object.entries(infos)) {
    const value = given[name]?.trim();
    const kept = info.type === 'secret' ? before?.secrets[name] : before?.fields[name];
    const next = value === undefined ? kept : value;
    if (!next) continue;
    if (info.type === 'choice' && info.choices && !Object.hasOwn(info.choices, next))
      faults[name] = 'Select one of the options';
    if (info.type === 'address' && forbidden.some((rule) => rule.test(hostOf(next))))
      faults[name] = 'This address is not allowed';
    (info.type === 'secret' ? secrets : fields)[name] = next;
  }
  const unknown = Object.keys(given).find((name) => !Object.hasOwn(infos, name));
  if (unknown !== undefined) throw new Problem(422, 'input', `${entry.name} has no field ${unknown}`);
  if (Object.keys(faults).length > 0) throw new Problem(422, 'input', Object.values(faults)[0]!, { fields: faults });
  if (before && hasMoved(entry, before, { fields, secrets }))
    for (const name of Object.keys(secrets)) if (!given[name]?.trim()) delete secrets[name];
  return { fields, secrets };
}

export const asksKey = ({ connect, provides }: PluginEntry): boolean =>
  !provides.includes('platform') && Object.values(connect?.fields ?? {}).some(({ type }) => type === 'secret');

const telling = /expir|revok|disabled|deactivat|suspend|not active/i;
const lowered = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label);
export function aboutKey(error: unknown, { connect }: PluginEntry, { secrets }: Split): unknown {
  const { code, text } = readFault(error);
  if (code !== 'login' || telling.test(text)) return error;
  const given = Object.entries(connect?.fields ?? {}).filter(([name, { type }]) => type === 'secret' && secrets[name]);
  const [only] = given.length === 1 ? given : [];
  return new HostError('login', only ? `Wrong ${lowered(only[1].label ?? 'key')}` : undefined);
}

export const missingFields = (entry: PluginEntry, { fields, secrets }: Split): string[] =>
  Object.entries(entry.connect?.fields ?? {})
    .filter(([name, info]) => !info.optional && info.default === undefined && !fields[name] && !secrets[name])
    .map(([name]) => name);
