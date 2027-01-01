import type { Draft } from '@labstead/sdk';
import type { agent, build, change, gitops, pullRequest, repo } from '@labstead/sdk/kinds';
import { momentsBetween } from './cycles.ts';
import { dice, seedOf } from './noise.ts';
import { DAY, FIRST_DAY, HOUR, MINUTE, SECOND } from './time.ts';
import { fileOf, installsBetween, repoLink } from './versions.ts';
import type { World } from './world.ts';

export const commitId = (text: string) => seedOf(text).toString(16).padStart(8, '0').slice(0, 7);
const GIT = 'https://git.example.com';

const pushCycle = (id: string, pushed: number) => ({
  every: 1.7 * DAY,
  first: FIRST_DAY - pushed * MINUTE,
  jitter: 9 * HOUR + (seedOf(id) % 100) * MINUTE,
});
export const repos = (world: World): Draft<typeof repo>[] => {
  const open = pullRequests(world).filter(({ state }) => state === 'pending');
  return world.home.repos.map((spec) => ({
    id: spec.id,
    name: spec.name,
    link: `${GIT}/${spec.id}`,
    app: 'forgejo',
    branch: 'main',
    pushedAt:
      momentsBetween(spec.id, pushCycle(spec.id, spec.pushed), world.time - 9 * DAY, world.time)[0]?.at ??
      world.time - 9 * DAY,
    pulls: open.filter((pull) => pull.repo === spec.id).length,
    issues: spec.issues,
    private: spec.private,
  }));
};

export interface OwnChange {
  name: string;
  app: string;
  type: 'settings' | 'update' | 'install' | 'remove' | 'undo';
  before?: string;
  after?: string;
  undoneAt?: number;
}
export const changes = (world: World): Draft<typeof change>[] => {
  const common = world.isCluster ? { repo: world.home.repo, branch: 'main' } : {};
  const installs = installsBetween(world, world.time - 90 * DAY, world.time).map(
    ({ app, at, before, after }): Draft<typeof change> => {
      const id = `${app.id}-${at}`;
      return {
        id,
        name: `Update ${app.name} to ${after}`,
        app: app.id,
        at,
        author: 'Updates',
        automatic: true,
        type: 'update',
        before,
        after,
        ...common,
        commit: world.isCluster ? commitId(id) : undefined,
      };
    },
  );
  const own = world.store.list<OwnChange>('change:').map(
    ([id, { at, value }]): Draft<typeof change> => ({
      id,
      at,
      author: 'Alex',
      automatic: false,
      ...value,
      ...common,
      commit: world.isCluster ? commitId(id) : undefined,
    }),
  );
  return [...own, ...installs].sort((a, b) => b.at - a.at);
};

const proposals = {
  home: [
    {
      id: 'alex/compose#41',
      name: 'Mount the movies folder at boot',
      repo: 'alex/compose',
      author: 'Alex',
      hours: 5,
      checks: 'passed',
      branch: 'mount-movies',
    },
    {
      id: 'alex/blog#18',
      name: 'Add a dark theme',
      repo: 'alex/blog',
      author: 'Kim',
      hours: 30,
      checks: 'running',
      branch: 'dark-theme',
    },
  ],
  cluster: [
    {
      id: 'alex/cluster#212',
      name: 'Give Prometheus more storage',
      repo: 'alex/cluster',
      author: 'Alex',
      hours: 3,
      checks: 'passed',
      branch: 'metrics-volume',
    },
    {
      id: 'alex/cluster#209',
      name: 'Move Mosquitto to Pi 1',
      repo: 'alex/cluster',
      author: 'Alex',
      hours: 52,
      checks: 'failed',
      branch: 'mosquitto',
    },
    {
      id: 'alex/bakery#64',
      name: 'Show opening hours on phones',
      repo: 'alex/bakery',
      author: 'Kim',
      hours: 20,
      checks: 'passed',
      branch: 'hours',
    },
  ],
} as const;
export const pullRequests = (world: World): Draft<typeof pullRequest>[] => {
  const own = world.store.list<{ name: string; repo: string; branch: string; into: string }>('pull:').map(
    ([id, { at, value }]): Draft<typeof pullRequest> => ({
      id,
      ...value,
      author: 'Alex',
      openedAt: at,
      checks: 'passed',
      state: decisionOf(world, id),
    }),
  );
  const known = proposals[world.home.id].map(
    ({ hours, ...one }): Draft<typeof pullRequest> => ({
      ...one,
      into: 'main',
      openedAt: world.time - (world.time % DAY) - hours * HOUR,
      state: decisionOf(world, one.id),
    }),
  );
  return [...own, ...known].map((one) => ({
    ...one,
    link: `${GIT}/${one.repo}/pulls/${one.id.split('#')[1]}`,
    app: 'forgejo',
  }));
};
const decisionOf = (world: World, id: string) =>
  world.store.get<'approved' | 'declined'>(`decided:${id}`)?.value ?? 'pending';

const LONGEST = 6;
export const builds = (world: World): Draft<typeof build>[] =>
  world.home.repos.flatMap((spec) =>
    momentsBetween(spec.id, pushCycle(spec.id, spec.pushed), world.time - LONGEST * DAY, world.time).map(
      ({ index, at }): Draft<typeof build> => {
        const id = `${spec.id}/${index}`;
        const retried = world.store.get(`retry:${id}`);
        const startedAt = retried?.at ?? at;
        const took = (70 + (seedOf(id) % 160)) * SECOND;
        const bad =
          spec.name === 'recipes' || spec.name === 'trails' ? index % 2 === 0 : dice(seedOf(spec.id), index) < 0.08;
        const busy = world.time < startedAt + took;
        const canceled = world.store.has(`cancel:${id}`);
        const state = canceled ? 'failed' : busy ? 'running' : bad && !retried ? 'failed' : 'succeeded';
        return {
          id,
          name: `${spec.name} ${index + 400}`,
          link: `${GIT}/${spec.id}/actions/runs/${index + 400}`,
          app: 'forgejo',
          state,
          repo: spec.id,
          branch: 'main',
          commit: commitId(id),
          startedAt,
          took: busy ? world.time - startedAt : took,
          problem: canceled ? 'Canceled' : state === 'failed' ? 'Test "search finds a page" failed' : undefined,
        };
      },
    ),
  );

const SYNC = 3 * MINUTE;
export const gitopsApps = (world: World): Draft<typeof gitops>[] => {
  if (!world.isCluster) return [];
  const newest = new Map<string, string>();
  for (const { app, commit } of changes(world)) if (app && commit && !newest.has(app)) newest.set(app, commit);
  return world.apps.map((spec) => {
    const mark = world.store.get<number>(`sync:${spec.id}`);
    const busy = mark !== undefined && world.time < mark.at + mark.value;
    const off = spec.outOfSync !== undefined && mark === undefined;
    return {
      id: spec.id,
      name: spec.name,
      app: spec.id,
      logo: spec.logo,
      state: busy ? 'syncing' : off ? 'outOfSync' : 'synced',
      health: spec.id === 'longhorn' && !world.store.has('rebuild:photos') ? 'degraded' : 'healthy',
      repo: repoLink(world),
      path: fileOf(world, spec),
      branch: 'main',
      commit: newest.get(spec.id) ?? commitId(spec.id),
      syncedAt: mark && !busy ? mark.at + mark.value : world.time - (world.time % SYNC),
      automatic: !off,
      problem: off ? spec.outOfSync : undefined,
    };
  });
};

const helpers = [
  { id: 'theme', name: 'Add a dark theme', project: 'blog', state: 'running', minutes: 4 },
  {
    id: 'mount',
    name: 'Mount the movies folder at boot',
    project: 'compose',
    state: 'pending',
    minutes: 62,
    question: 'Restart the containers that use the folder?',
  },
  { id: 'search', name: 'Fix the search', project: 'recipes', state: 'succeeded', minutes: 190 },
] as const;
export const agents = (world: World): Draft<typeof agent>[] =>
  helpers.map(({ id, name, project, state, minutes, ...rest }) => {
    const mark = world.store.get<'answered' | 'stopped'>(`agent:${id}`);
    const now = mark ? (mark.value === 'stopped' ? 'failed' : 'running') : state;
    return {
      id,
      name,
      project,
      state: now,
      question: now === 'pending' && 'question' in rest ? rest.question : undefined,
      startedAt: world.time - (minutes + 20) * MINUTE,
      changedAt: mark?.at ?? world.time - minutes * MINUTE,
    };
  });
