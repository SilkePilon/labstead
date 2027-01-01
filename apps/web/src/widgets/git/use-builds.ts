import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';

export type Build = ItemOf<'build'>;
export interface Pipeline {
  id: string;
  name: string;
  repo?: ItemOf<'repo'>;
  runs: Build[];
}
const shortRepo = (name: string) => name.split('/').at(-1)!;
const title = (name: string) => shortRepo(name).replace(/^./, (first) => first.toUpperCase());
export function useBuilds() {
  const format = useFormat();
  const { items, state } = useItems('build');
  const repos = useItems('repo').items;
  return useMemo(() => {
    const list = [...items].sort((a, b) => (b.startedAt ?? b.seen) - (a.startedAt ?? a.seen));
    const byId = new Map(repos.map((repo) => [repo.id, repo]));
    const nameOf = (build: Build) => title(byId.get(build.repo ?? '')?.name ?? build.repo ?? build.name);
    const pipelines = [...Map.groupBy(list, (build) => build.repo ?? build.name)].map(
      ([id, runs]): Pipeline => ({ id, name: nameOf(runs[0]!), repo: byId.get(id), runs }),
    );
    const ended = ({ runs }: Pipeline) => runs.find(({ state }) => state === 'succeeded' || state === 'failed');
    const failing = pipelines.filter((pipeline) => ended(pipeline)?.state === 'failed');
    return {
      state,
      list,
      pipelines,
      failing,
      nameOf,
      today: list.filter(({ startedAt }) => startedAt && format.daysFrom(startedAt) === 0).length,
    };
  }, [items, state, repos, format]);
}
