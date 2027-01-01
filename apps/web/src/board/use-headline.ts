import type { Issue } from '@labstead/protocol';
import { useMemo } from 'react';
import { DAY, useFormat } from '../format';
import { useIssues, useItems, useLost } from '../live/hooks';
import { kindOf } from '../live/kinds';
import { viewOfIssue } from '../open/issue';
import { useFresh } from '../plugins/use-plugins';
import type { Placed } from '../state/boards';
import type { View } from '../state/ui';
import { useNews } from '../widgets/news';
import { widgetOf } from '../widgets/registry';

export interface Line {
  title: string;
  note: string;
  view: View | null;
  adds?: boolean;
}
const GENERAL = 3;
const LONGEST = 44;
const says = /\s(?:is|are|was|has|can|cannot|did|does|needs?|failed|stopped|restarts?|ended|expired?s?|full)\b/;
const lower = (name: string) => (/^[A-Z][a-z]*(?![A-Za-z])/.test(name) ? name.toLowerCase() : name);
const ofPast: ReadonlySet<string> = new Set(['build']);

export function readsOf(widgets: readonly Placed[]) {
  const counts = new Map<string, number>();
  for (const { kind, source, size } of widgets)
    for (const read of widgetOf(kind, source)?.reads.slice(0, 1) ?? [])
      counts.set(read, (counts.get(read) ?? 0) + (size === '2x2' ? 2 : 1));
  return [...counts].sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
}
const concerns = (issue: Issue, reads: ReadonlySet<string>) =>
  Boolean(issue.kind && reads.has(issue.kind)) || (Boolean(issue.app) && reads.has('app'));

export function useHeadline(name: string, widgets: readonly Placed[], first: boolean): Line {
  const format = useFormat();
  const lost = useLost();
  const fresh = useFresh();
  const news = useNews();
  const { issues } = useIssues();
  const { items: machines } = useItems('machine');
  const { items: apps } = useItems('app');
  const reads = useMemo(() => readsOf(widgets), [widgets]);
  const main = reads.find((kind) => kindOf(kind)?.state && !ofPast.has(kind)) ?? 'app';
  const { items } = useItems(main);
  const general = first || reads.length >= GENERAL + 2 || widgets.some((widget) => widget.kind === 'needs');

  if (lost) return { title: 'Connection lost', note: 'Reconnecting…', view: null };
  if (!widgets.length) return { title: name, note: 'No widgets', view: null };
  const own = new Set(reads);
  const bad = issues.filter((issue) => issue.tone === 'bad' && (general || concerns(issue, own)));
  const worst = bad.find((issue) => issue.kind === 'machine' || issue.kind === 'platform') ?? bad[0];
  const open = issues.filter((issue) => general || concerns(issue, own)).length;
  const waiting = `${open} ${open === 1 ? 'needs' : 'need'} attention`;
  if (worst) {
    const since = format.since(worst.since);
    const about = apps.find(({ id }) => id === worst.app)?.name ?? worst.title.split(': ', 1)[0]!;
    const whole = says.test(worst.title) ? worst.title : `${worst.title} needs attention`;
    return {
      title: whole.length > LONGEST ? `${about.length > LONGEST ? 'One thing' : about} needs attention` : whole,
      note: open > 1 ? format.plural(open, 'open issue') : (worst.why ?? `Since ${since}`),
      view: open > 1 ? { name: 'needs' } : viewOfIssue(worst),
    };
  }
  const counted =
    format.plural(apps.length, 'app') + (machines.length ? ` on ${format.plural(machines.length, 'machine')}` : '');
  if (general && open && (apps.length || machines.length))
    return {
      title: apps.length ? 'All apps running' : 'All machines online',
      note: waiting,
      view: { name: 'needs' },
    };
  if (general) {
    if (!machines.length && !apps.length)
      return { title: name, note: format.plural(widgets.length, 'widget'), view: null };
    if (fresh[0])
      return {
        title: 'All systems operational',
        note: fresh.length === 1 ? `${fresh[0].name} found, not connected yet` : `${fresh.length} new apps found`,
        view: { name: 'found' },
      };
    if (news.length)
      return {
        title: 'All systems operational',
        note: `${format.plural(news.length, 'new widget')} available`,
        view: null,
        adds: true,
      };
    return {
      title: 'All systems operational',
      note: apps.length ? counted : format.plural(machines.length, 'machine'),
      view: { name: 'apps' },
    };
  }
  const kind = kindOf(main);
  const states = kind?.state ? kind.fields[kind.state]?.states : undefined;
  if (!kind || !states || !items.length)
    return { title: name, note: format.plural(widgets.length, 'widget'), view: null };
  const good = Object.entries(states).find(([, state]) => state.tone === 'ok');
  const toneOf = (item: object) => states[String((item as Record<string, unknown>)[kind.state!])]?.tone;
  const off = items.filter((item) => toneOf(item) === 'bad');
  if (off[0])
    return {
      title: off.length === 1 ? `${off[0].name} needs attention` : `${off.length} ${lower(kind.plural)} need attention`,
      note: counted,
      view: { name: 'list', id: main },
    };
  const look = items.filter((item) => toneOf(item) === 'look');
  if (look[0]) {
    const label = states[String((look[0] as Record<string, unknown>)[kind.state!])]!.label.toLowerCase();
    return {
      title: look.length === 1 ? `${look[0].name} ${label}` : `${look.length} ${lower(kind.plural)} ${label}`,
      note: counted,
      view: { name: 'list', id: main },
    };
  }
  const counts = `${items.length.toLocaleString('en-US')} ${lower(items.length === 1 ? kind.name : kind.plural)}`;
  if (good && !items.some((item) => toneOf(item) === 'ok'))
    return { title: name, note: counts, view: { name: 'list', id: main } };
  const reboot =
    main === 'machine'
      ? machines
          .filter((machine) => machine.rebootAt && machine.rebootAt - Date.now() < DAY)
          .sort((a, b) => a.rebootAt! - b.rebootAt!)[0]
      : undefined;
  return {
    title: `All ${lower(kind.plural)} ${(good?.[1].label ?? 'OK').toLowerCase()}`,
    note: reboot ? `${reboot.name} reboots at ${format.clock(reboot.rebootAt!)}` : main === 'app' ? counted : counts,
    view: { name: 'list', id: main },
  };
}
