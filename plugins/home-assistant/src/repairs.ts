import type { Draft, issue } from '@labstead/sdk';
import type { House } from './house.ts';
import type { Repair } from './shapes.ts';
import { timeOf } from './states.ts';

const LONGEST = 300;

const fill = (text: string, values: Record<string, string> | null) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => values?.[name] ?? whole);
const plain = (text: string) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`]|^#+\s*/gm, '')
    .split(/\n\s*\n/)[0]!
    .replace(/\s+/g, ' ')
    .trim();
const cut = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1).trimEnd()}…` : text);

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).replaceAll('_', ' ');

export const repairItem = (repair: Repair, words: Record<string, string>, link: string): Draft<typeof issue> => {
  const { domain, issue_id, translation_key, translation_placeholders, severity, created } = repair;
  const word = (part: string) => {
    const text = words[`component.${domain}.issues.${translation_key ?? issue_id}.${part}`];
    return text && plain(fill(text, translation_placeholders));
  };
  const why = word('description') ?? word('fix_flow.step.confirm.description');
  return {
    id: `repair/${domain}/${issue_id}`,
    name: cut(word('title') ?? sentence(translation_key ?? issue_id)),
    why: why && cut(why),
    level: severity === 'warning' ? 'look' : 'bad',
    since: timeOf(created) ?? 0,
    link,
  };
};
export const repairItems = ({ repairs, words }: House, link: string) =>
  repairs.map((repair) => repairItem(repair, words, link));
