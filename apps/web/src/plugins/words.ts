import type { PluginEntry } from '@labstead/protocol';
import type { Rule } from '@labstead/sdk';
import { kindOf } from '../live/kinds';

const abilities: [id: keyof PluginEntry['abilities'], name: string][] = [
  ['terminal', 'Open a terminal'],
  ['run', 'Run commands on machines'],
  ['files', 'Read and write files'],
  ['setup', 'Change the setup of apps'],
  ['updates', 'Install updates'],
];
export interface Right {
  id: string;
  name: string;
  what?: string;
  rule: Rule;
}
const small = (text: string) => (/^[A-Z]{2}/.test(text) ? text : text.toLowerCase());
const namesOf = (id: string) => kindOf(id)?.plural ?? id;
const firstUp = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
export function rightsOf(plugin: PluginEntry): Right[] {
  const own = plugin.from === 'own';
  const rights = new Map<string, Right>();
  const targets = (id: string) =>
    plugin.actions.flatMap((action) => (action.id === id && action.on ? small(namesOf(action.on)) : []));
  for (const { id, name, what, rule } of plugin.actions)
    if (!rights.has(id))
      rights.set(id, { id, name, what: what ?? firstUp(and.format(targets(id))), rule: own ? 'block' : rule });
  const usual: Rule = own ? 'block' : 'allow';
  for (const [id, name] of abilities) if (plugin.abilities[id]) rights.set(id, { id, name, rule: usual });
  if (plugin.sees.includes('machine'))
    rights.set('use-machines', { id: 'use-machines', name: 'Use the connection to machines', rule: usual });
  return [...rights.values()];
}

export const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
const MOST = 5;
export function readsOf(plugin: PluginEntry) {
  const names = [...new Set([...plugin.provides, ...plugin.details, ...plugin.sees])].map((id) => small(namesOf(id)));
  const rest = names.length - MOST;
  return names.length ? `Read ${and.format(rest > 1 ? [...names.slice(0, MOST), `${rest} more`] : names)}` : '';
}

export const publishers: Record<PluginEntry['from'], string> = {
  labstead: 'Official',
  community: 'Community, reviewed',
  own: 'Added here, not reviewed',
};
export const textOf = (plugin: PluginEntry) =>
  `${plugin.name} ${plugin.what} ${plugin.about} ${plugin.group}`.toLowerCase();
export const needsKey = ({ connect, provides }: PluginEntry) =>
  connect !== null &&
  !connect.optional &&
  Object.values(connect.fields).some(
    ({ optional, type }) => !optional || (type === 'secret' && !provides.includes('platform')),
  );
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
