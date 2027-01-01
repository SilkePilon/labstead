import type { UpdateStep, UpdateTarget } from '@labstead/protocol';
import { repoAddress, sameRepo } from '@labstead/sdk';
import { useFormat } from '../format';
import { useItem, useItems } from '../live/hooks';
import { pluginOf } from '../live/kinds';
import { isIcon } from '../ui/icon';
import type { Stop } from './Marks';
import { roughly } from './words';

export function useStops(steps: readonly UpdateStep[], target: UpdateTarget, down?: number | null): Stop[] {
  const format = useFormat();
  const app = useItem('app', target.kind === 'app' ? target.id : undefined).item;
  const sync = useItem('gitops', app?.gitops).item;
  const repos = useItems('repo').items;
  const path = app?.repo ? repoAddress(app.repo)?.path.toLowerCase() : undefined;
  const repo =
    repos.find(({ link }) => link && app?.repo && sameRepo(link, app.repo)) ??
    repos.find(({ name }) => path !== undefined && path.endsWith(name.toLowerCase()));
  const logoOf = (item: typeof sync | typeof repo) => item && pluginOf(item.from[0]?.plugin ?? '')?.logo;
  const marks: Partial<Record<UpdateStep['id'], string>> = {
    write: steps.some(({ id }) => id === 'sync') ? logoOf(repo) : undefined,
    sync: logoOf(sync),
    start: target.logo,
  };
  const timeOf = ({ id, state, text, at }: UpdateStep) => {
    if (state !== 'done') return undefined;
    if (id === 'verify' && text) return text;
    if (id === 'start' && typeof down === 'number')
      return down < 1000 ? 'No downtime' : `${roughly(down, format)} down`;
    return at ? format.clock(at) : undefined;
  };
  return steps.map((step) => ({
    id: step.id,
    icon: isIcon(step.icon) ? step.icon : 'check',
    mark: marks[step.id],
    name: step.name,
    time: timeOf(step),
    bad: step.state === 'failed',
  }));
}
