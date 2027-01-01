import { createHash } from 'node:crypto';
import type { Task } from '@labstead/protocol';
import type { Home } from './homes.ts';
import { seedOf } from './noise.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const gitKinds: Record<string, string> = {
  repo: 'forgejo',
  change: 'forgejo',
  pullRequest: 'forgejo',
  build: 'forgejo',
  gitops: 'argocd',
};
const page = 'updates- updates held- held changes sync- sync builds- builds activity- activity updates+ changes+';
const commitOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 7);

export function addGit(home: Home, name: string, now: number) {
  const { items } = home;
  const apps = items.app ?? [];
  const git = name !== 'docker';
  const link = 'https://git.example.com/alex/homelab';
  items.route ??= apps
    .filter((_, i) => i % 5 !== 4)
    .map(({ id, name: title }) => ({
      id: `${id}-route`,
      name: title,
      host: `${id}.home.example`,
      app: id,
      state: 'running' as const,
      reach: 'private' as const,
      requests: 1000 + (seedOf(id) % 9000),
    }));
  items.logError = [
    ...(items.logError ?? []),
    ...apps.map(({ id, name: title }) => ({
      id: `${id}-errors`,
      name: 'Connection refused',
      app: id,
      count: 12,
      level: 'error' as const,
      firstAt: now - 20 * DAY,
      lastAt: now - 3 * HOUR,
      sample: `${title}: connection refused`,
    })),
  ];
  items.repo = [
    { id: 'homelab', name: 'alex/homelab', link, branch: 'main', pulls: 2, private: true },
    { id: 'blog', name: 'alex/blog', link: 'https://git.example.com/alex/blog', branch: 'main' },
    { id: 'shop', name: 'alex/shop', link: 'https://git.example.com/alex/shop', branch: 'main' },
    { id: 'recipes', name: 'alex/recipes', link: 'https://git.example.com/alex/recipes', branch: 'main' },
  ];
  const people = ['Updates', 'Updates', 'Alex', 'Updates', 'Kim'];
  items.change = Array.from({ length: 64 }, (_, i) => {
    const app = apps[(i * 7 + 2) % apps.length]!;
    const author = people[i % people.length]!;
    const update = author === 'Updates';
    const at = now - Math.round((i * 0.46 + (i % 3) * 0.1) * DAY) - 90 * MINUTE;
    return {
      id: `change-${i}`,
      name: update ? `Update ${app.name} to ${app.version}` : `Change ${i % 2 ? 'exposure' : 'memory'} of ${app.name}`,
      app: app.id,
      at,
      author,
      automatic: update,
      type: update ? ('update' as const) : ('settings' as const),
      ...(update && { before: `${app.version}-1`, after: app.version }),
      ...(git && {
        commit: commitOf(`change ${i}`),
        repo: 'homelab',
        branch: 'main',
        link: `${link}/commit/${commitOf(`change ${i}`)}`,
      }),
    };
  });
  const broken = home.issues.find(({ tone, app }) => tone === 'bad' && app);
  if (broken?.app) {
    const app = apps.find(({ id }) => id === broken.app)!;
    items.change.unshift({
      id: 'change-bad',
      name: `Update ${app.name} to ${app.version}`,
      app: app.id,
      at: broken.since - 5 * MINUTE,
      author: 'Updates',
      automatic: true,
      type: 'update',
      before: '5.2.2',
      after: app.version,
      ...(git && {
        commit: commitOf('bad'),
        repo: 'homelab',
        branch: 'main',
        link: `${link}/commit/${commitOf('bad')}`,
      }),
    });
  }
  items.pullRequest = [
    {
      id: 'alex/homelab#41',
      name: 'Mount the movies folder at boot',
      repo: 'homelab',
      author: 'Alex',
      openedAt: now - 5 * HOUR,
      checks: 'passed',
      branch: 'mount-movies',
      into: 'main',
      state: 'pending',
      link: `${link}/pulls/41`,
    },
    {
      id: 'alex/blog#18',
      name: 'Add a dark theme',
      repo: 'blog',
      author: 'Kim',
      openedAt: now - 30 * HOUR,
      checks: 'running',
      branch: 'dark-theme',
      into: 'main',
      state: 'pending',
      link: 'https://git.example.com/alex/blog/pulls/18',
    },
    {
      id: 'alex/shop#64',
      name: 'Show opening hours on phones and in the footer of every page of the shop',
      repo: 'shop',
      author: 'Kim',
      openedAt: now - 52 * HOUR,
      checks: 'failed',
      branch: 'hours',
      into: 'main',
      state: 'pending',
      link: 'https://git.example.com/alex/shop/pulls/64',
    },
  ];
  items.build = ['blog', 'shop', 'recipes', 'homelab'].flatMap((repo, r) =>
    Array.from({ length: 14 }, (_, i) => {
      const bad = (repo === 'recipes' && (i === 0 || i === 5)) || (repo === 'shop' && i === 7);
      return {
        id: `${repo}/${400 - i}`,
        name: `${repo} ${400 - i}`,
        repo,
        branch: 'main',
        commit: commitOf(`${repo} ${i}`),
        state: bad ? ('failed' as const) : repo === 'blog' && i === 0 ? ('running' as const) : ('succeeded' as const),
        startedAt: now - Math.round((i * 7.3 + r * 2.1) * HOUR) - 4 * MINUTE,
        took: (40 + (seedOf(`${repo} ${i}`) % 260)) * 1000,
        link: `https://git.example.com/alex/${repo}/actions/runs/${400 - i}`,
        ...(bad && { problem: 'Test "search finds a page" failed' }),
      };
    }),
  );
  home.boards.push({
    id: 'git',
    name: 'Updates and git',
    icon: 'commit',
    auto: false,
    widgets: page.split(' ').map((word, i) => ({
      id: `git-${i}`,
      kind: word.replace(/[-+]$/, ''),
      size: word.endsWith('-') ? '1x1' : word.endsWith('+') ? '2x2' : '2x1',
    })),
  });
  if (!git) return;
  items.gitops = apps.map(({ id, name: title, logo }) => ({
    id,
    name: title,
    app: id,
    ...(logo && { logo }),
    state: id === 'grafana' ? ('outOfSync' as const) : ('synced' as const),
    health: id === broken?.app ? ('failed' as const) : id === 'longhorn' ? ('degraded' as const) : ('healthy' as const),
    repo: link,
    path: `apps/${id}`,
    branch: 'main',
    commit: commitOf(id),
    syncedAt: now - 3 * MINUTE,
    automatic: id !== 'grafana',
    ...(id === 'grafana' && { problem: 'Deployment and ConfigMap differ from git' }),
  }));
  for (const app of apps) Object.assign(app, { gitops: app.id, repo: link, repoPath: `apps/${app.id}` });
}

type Entry = { id: string } & Record<string, unknown>;
type Call = (input: any, who: any) => unknown;
interface Tools {
  list: (topic: string) => Map<string, Entry>;
  put: (topic: string, entries: Entry[], gone?: string[]) => void;
  work: (what: string, action: string, on: Entry | undefined, steps: string[], end: () => void) => Task;
  before: Record<string, Call>;
}
const own = new Set(['gitops', 'pullRequest', 'build']);
export function createGit({ list, put, work, before }: Tools): Record<string, Call> {
  const change = (kind: string, id: string, next: object) =>
    put(`items:${kind}`, [{ ...list(`items:${kind}`).get(id)!, ...next }]);
  return {
    'actions.run': (input, who) => {
      const { action, kind, id } = input;
      if (!own.has(kind)) return before['actions.run']!(input, who);
      const item = list(`items:${kind}`).get(id)!;
      if (action === 'sync') {
        change(kind, id, { state: 'syncing' });
        return work(`Sync ${item.name}`, action, item, ['Syncing…', 'Waiting for the app…'], () =>
          change(kind, id, { state: 'synced', health: 'healthy', problem: undefined, syncedAt: Date.now() }),
        );
      }
      if (action === 'refresh')
        return work(`Check ${item.name}`, action, item, ['Checking…'], () =>
          change(kind, id, { syncedAt: Date.now() }),
        );
      if (action === 'merge' || action === 'close')
        return work(`${action} ${item.name}`, action, item, [action === 'merge' ? 'Merging…' : 'Closing…'], () =>
          change(kind, id, { state: action === 'merge' ? 'approved' : 'declined' }),
        );
      if (action === 'retry') change(kind, id, { state: 'running', startedAt: Date.now(), problem: undefined });
      return work(`${action} ${item.name}`, action, item, ['Starting…'], () =>
        change(kind, id, action === 'retry' ? { state: 'running' } : { state: 'failed', problem: 'Canceled' }),
      );
    },
    'questions.ask': (input, who) => {
      if (input.question !== 'argocd.differences') return before['questions.ask']?.(input, who) ?? null;
      return input.id === 'grafana'
        ? [
            { kind: 'Deployment', name: 'grafana', namespace: 'monitoring', state: 'Differs from git' },
            { kind: 'ConfigMap', name: 'grafana-dashboards', namespace: 'monitoring', state: 'Not in git' },
          ]
        : [{ kind: 'Deployment', name: input.id, namespace: 'default', state: 'Degraded' }];
    },
  };
}
