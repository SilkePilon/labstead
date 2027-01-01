import type { Issue } from '@labstead/protocol';
import { listed, many } from './text.ts';

const joined: Record<string, { title(count: number): string; opens: string; name: RegExp }> = {
  'update.review': { title: (count) => `${many(count, 'update')} to review`, opens: 'updates', name: / \S+$/ },
};
export const isJoined = (rule: string) => Object.hasOwn(joined, rule);

const weight = ({ tone, muted }: Issue) => (muted ? 2 : 0) + (tone === 'bad' ? 0 : 1);
const byUrgency = (a: Issue, b: Issue) => weight(a) - weight(b) || b.since - a.since;

export const together = (issues: Issue[]): Issue[] => {
  const single: Issue[] = [];
  const groups = new Map<string, Issue[]>();
  for (const issue of issues) {
    if (isJoined(issue.rule)) groups.set(issue.rule, [...(groups.get(issue.rule) ?? []), issue]);
    else single.push(issue);
  }
  for (const [rule, list] of groups) {
    const { title, opens, name } = joined[rule]!;
    if (list.length === 1) {
      single.push({ ...list[0]!, id: rule, opens });
      continue;
    }
    single.push({
      ...{ id: rule, rule, tone: list[0]!.tone, title: title(list.length), kind: list[0]!.kind, opens },
      why: listed(list.map((issue) => issue.title.replace(name, ''))),
      ...{ since: Math.min(...list.map(({ since }) => since)), ended: null, muted: list.every(({ muted }) => muted) },
    });
  }
  return single.sort(byUrgency);
};
