import type { PluginEntry } from '@labstead/protocol';

type Given = Record<string, string | undefined>;
const words: [RegExp, string[]][] = [
  [/pass/i, ['password', 'key']],
  [/user|login|account|token_?(id|name)/i, ['username']],
  [/webhook/i, ['webhook', 'address']],
  [/topic/i, ['topic']],
  [/chat|room|channel/i, ['chat']],
];

export interface Fitted {
  fields: Record<string, string>;
  missing: string[];
}

export function fitFields(entry: PluginEntry, given: Given): Fitted {
  const fields: Record<string, string> = {};
  const missing: string[] = [];
  const infos = Object.entries(entry.connect?.fields ?? {});
  const used = new Set<string>();
  const take = (names: string[]) => {
    const name = names.find((one) => given[one] && !used.has(one));
    if (name) used.add(name);
    return name && given[name];
  };
  const exact = infos.filter(([name]) => given[name]);
  for (const [name] of exact) {
    fields[name] = given[name]!;
    used.add(name);
  }
  for (const [name, info] of infos) {
    if (fields[name] !== undefined) continue;
    const named = words.find(([pattern]) => pattern.test(name) || pattern.test(info.label ?? ''))?.[1];
    const wanted = named ?? (info.type === 'address' ? ['address'] : info.type === 'secret' ? ['key', 'password'] : []);
    const value = info.type === 'choice' ? undefined : take(wanted);
    if (value) fields[name] = value;
    else if (!info.optional && info.default === undefined) missing.push(name);
  }
  return { fields, missing };
}

export const addressName = (entry: PluginEntry): string | undefined =>
  Object.entries(entry.connect?.fields ?? {}).find(([, { type }]) => type === 'address')?.[0];
