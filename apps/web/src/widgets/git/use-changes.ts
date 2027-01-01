import type { Issue } from '@labstead/protocol';
import { useMemo } from 'react';
import { HOUR, MINUTE } from '../../format';
import { useIssues, useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import type { IconName } from '../../ui/icon';

export type Change = ItemOf<'change'>;
type App = ItemOf<'app'>;
const NEAR = HOUR;
const icons: Record<NonNullable<Change['type']>, IconName> = {
  update: 'update',
  settings: 'sliders',
  install: 'plus',
  remove: 'trash',
  undo: 'undo',
  other: 'commit',
};
export const iconOf = ({ type }: Change) => icons[type ?? 'other'];
export const titleOf = (change: Change, app: App | undefined) =>
  change.type === 'update' && change.after && app ? `${app.name} ${change.after}` : change.name;
const isBad = ({ tone }: Issue) => tone === 'bad';

export function causeOf(issue: Issue, changes: readonly Change[]): Change | undefined {
  const app = issue.app ?? (issue.kind === 'app' ? issue.on : undefined);
  if (!app || !isBad(issue)) return undefined;
  return changes.find(
    (change) =>
      change.app === app &&
      !change.undoneAt &&
      change.type !== 'undo' &&
      change.at <= issue.since + MINUTE &&
      issue.since - change.at < NEAR,
  );
}

const SITE = 'site';
export function undoOf(change: Change): string | undefined {
  if (!change.app || change.undoneAt || change.type === 'install' || change.type === 'remove' || change.type === 'undo')
    return undefined;
  const own = change.from.find(({ plugin }) => plugin === SITE)?.id;
  if (own && own !== change.commit) return own;
  return change.commit ? `git-${change.commit}` : undefined;
}

export function useChanges() {
  const { items, state } = useItems('change');
  const apps = useItems('app').items;
  const { issues } = useIssues();
  return useMemo(() => {
    const list = [...items].sort((a, b) => b.at - a.at);
    const byId = new Map(apps.map((app) => [app.id, app]));
    const broke = new Map<string, Issue>();
    for (const issue of issues) {
      const cause = causeOf(issue, list);
      if (cause && !broke.has(cause.id)) broke.set(cause.id, issue);
    }
    return { state, list, appOf: (change: Change) => byId.get(change.app ?? ''), broke };
  }, [items, state, apps, issues]);
}
