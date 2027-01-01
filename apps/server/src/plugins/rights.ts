import type { PluginEntry } from '@labstead/protocol';
import { type Ability, type Rule, standardKinds } from '@labstead/sdk';

const abilityTexts: Partial<Record<Ability, string>> = {
  terminal: 'Open a terminal',
  run: 'Run commands on machines',
  files: 'Read and write files',
  beside: 'Start helper containers beside an app',
  setup: 'Change the setup of apps',
  updates: 'Install updates',
};
const strength: Record<Rule, number> = { allow: 0, ask: 1, block: 2 };
export const stricter = (a: Rule, b: Rule): Rule => (strength[a] >= strength[b] ? a : b);

const kindName = (entry: PluginEntry, id: string) =>
  (standardKinds as Record<string, { plural: string }>)[id]?.plural ??
  entry.kinds.find((kind) => kind.id === id)?.plural ??
  id;

export function rightsOf(entry: PluginEntry): Map<string, string> {
  const rights = new Map<string, string>();
  for (const { id, name, permission } of entry.actions) rights.set(`action:${id}:${permission}`, name);
  for (const host of entry.reach) rights.set(`reach:${host}`, `Connect to ${host}`);
  for (const kind of entry.sees) rights.set(`sees:${kind}`, `Read ${kindName(entry, kind).toLowerCase()}`);
  for (const [ability, text] of Object.entries(abilityTexts))
    if (entry.abilities[ability as Ability]) rights.set(`ability:${ability}`, text);
  if (entry.needs) rights.set(`needs:${entry.needs}`, `Use the connection of ${entry.needs}`);
  return rights;
}

export const newRights = (entry: PluginEntry, accepted: readonly string[]): string[] =>
  [...rightsOf(entry)].filter(([right]) => !accepted.includes(right)).map(([, text]) => text);

export function ruleTable(entry: PluginEntry, chosen: Record<string, Rule>): Record<string, Rule> {
  const own = entry.from === 'own';
  const rules: Record<string, Rule> = {};
  for (const { id, rule } of entry.actions) rules[id] = chosen[id] ?? (own ? 'block' : rule);
  for (const ability of Object.keys(abilityTexts))
    if (entry.abilities[ability as Ability]) rules[ability] = chosen[ability] ?? (own ? 'block' : 'allow');
  if (entry.sees.includes('machine')) rules['use-machines'] = chosen['use-machines'] ?? (own ? 'block' : 'allow');
  return rules;
}
