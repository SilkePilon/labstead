import { type app, type Change, type gitops, type Item, type Json, sameRepo } from '@labstead/sdk';
import type { Actor, ChangeRun, Core, Events } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import type { Checkouts } from './checkout.ts';
import { type App, askSetup, canSetup, targetOf } from './draft.ts';
import type { Kept } from './records.ts';

type GitOps = Item<typeof gitops>;

const SYNC_MS = 15 * 60_000;
const START_MS = 10 * 60_000;
const ASK_AGAIN_MS = 15_000;

const until = async (
  core: Core,
  kind: string,
  check: () => boolean,
  { signal, limit, nudge, late }: { signal?: AbortSignal; limit: number; nudge?: () => void; late: string },
) => {
  signal?.throwIfAborted();
  if (check()) return;
  const done = Promise.withResolvers<void>();
  const look = () => {
    try {
      if (check()) done.resolve();
    } catch (error) {
      done.reject(error);
    }
  };
  const stop = core.bus.on('items', (data: Events['items']) => {
    if (data.kind === kind) look();
  });
  const again = setInterval(() => {
    nudge?.();
    look();
  }, ASK_AGAIN_MS);
  const timer = setTimeout(() => done.reject(new Problem(504, 'timeout', late)), limit);
  const abort = () => done.reject(signal!.reason);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await done.promise;
  } finally {
    stop();
    clearInterval(again);
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
};

const isCommit = (shown: string | undefined, commit: string) =>
  Boolean(shown && (shown.includes(commit) || (shown.length >= 7 && commit.startsWith(shown))));

const isDown = (app: App | undefined) =>
  Boolean(
    app &&
      (app.state === 'down' || (app.state === 'starting' && !app.ready) || (app.replicas !== 0 && app.ready === 0)),
  );

export const watchDowntime = (core: Core, apps: string[]) => {
  const since = new Map<string, number>();
  const total = new Map<string, number>();
  const look = (now = Date.now()) => {
    for (const id of apps) {
      const down = isDown(core.items.one('app', id) as App | undefined);
      const start = since.get(id);
      if (down && start === undefined) since.set(id, now);
      if (!down && start !== undefined) {
        total.set(id, (total.get(id) ?? 0) + now - start);
        since.delete(id);
      }
    }
  };
  const stop = core.bus.on('items', ({ kind }) => {
    if (kind === 'app') look();
  });
  return () => {
    stop();
    const now = Date.now();
    for (const [id, start] of since) total.set(id, (total.get(id) ?? 0) + now - start);
    return Math.max(0, ...total.values());
  };
};

export const createFollowing = (core: Core, checkouts: Checkouts) => {
  const actOn = async (item: GitOps, action: 'refresh' | 'sync', actor: Actor) => {
    const source = item.from.find(({ plugin }) => core.plugins.loaded(plugin)?.plugin.actions?.[action]);
    if (!source) return;
    const seen = core.items.view('gitops', item.id, source.connection) ?? item;
    await core.plugins.call(
      source.connection,
      ['actions', action, 'run'],
      { item: seen, input: {} } as unknown as Json,
      actor,
    );
    core.plugins.refresh(source.connection);
  };

  const sync = async (id: string, commit: string, before: string | undefined, merged: number, actor: Actor) => {
    const now = () => core.items.one('gitops', id) as GitOps | undefined;
    const item = now();
    if (!item) return;
    await actOn(item, 'refresh', actor).catch(() => {});
    let asked = item.automatic !== false;
    const arrived = (found: GitOps) =>
      isCommit(found.commit, commit) ||
      (found.commit !== undefined && found.commit !== before && (found.syncedAt ?? 0) >= merged);
    await until(
      core,
      'gitops',
      () => {
        const found = now();
        if (!found) return true;
        if (found.state === 'outOfSync' && !asked) {
          asked = true;
          void actOn(found, 'sync', actor).catch((error: unknown) => actor.note?.(`Sync failed: ${messageOf(error)}`));
        }
        return found.state === 'synced' && arrived(found);
      },
      {
        signal: actor.signal,
        limit: SYNC_MS,
        nudge: () => {
          for (const { connection } of now()?.from ?? []) core.plugins.refresh(connection, { kind: 'gitops' });
        },
        late: `${item.name} did not sync in ${SYNC_MS / 60_000} minutes`,
      },
    );
    if (actor.task) core.tasks.print(actor.task, `${item.name} synced ${commit.slice(0, 8)}`);
  };

  const start = async (id: string, files: Change[], record: Kept, actor: Actor) => {
    const edit = record.edits.find((one) => one.id === id || core.items.one(one.kind ?? 'app', one.id)?.app === id);
    const { source, item, app: target } = targetOf(core, edit ?? { id });
    if (record.way !== 'direct' && canSetup(core, source, 'after'))
      await askSetup(core, source, 'after', { item, files }, actor, START_MS);
    core.plugins.refresh(source.connection);
    if (target.state === 'stopped') return;
    let fresh = false;
    await until(
      core,
      'app',
      () => {
        const now = core.items.one('app', id) as App | undefined;
        if (!now || now.state === 'stopped') return true;
        if (fresh && now.state === 'down')
          throw new Problem(502, 'down', `${now.name} does not start${now.problem ? `: ${now.problem}` : ''}`);
        return now.state === 'running';
      },
      {
        signal: actor.signal,
        limit: START_MS,
        nudge: () => {
          fresh = true;
          core.plugins.refresh(source.connection);
        },
        late: `${target.name} did not start in ${START_MS / 60_000} minutes`,
      },
    );
  };

  return {
    revisions(apps: string[], address: string, files: Change[]) {
      const own = apps.flatMap((id) => core.items.one<typeof app>('app', id)?.gitops ?? []);
      const holds = ({ path = '' }: GitOps) =>
        files.some((file) => path === '' || path === '.' || file.path.startsWith(`${path}/`));
      const around = core.items
        .all<typeof gitops>('gitops')
        .filter((item) => item.repo && sameRepo(item.repo, address) && holds(item))
        .map(({ id }) => id);
      return Object.fromEntries(
        [...new Set([...own, ...around])].map((id) => [id, core.items.one<typeof gitops>('gitops', id)?.commit]),
      );
    },
    async sync(record: Kept, merged: number, run: ChangeRun) {
      const actor: Actor = run;
      if (record.checkout) await checkouts.update(record.checkout, actor);
      const groups = Object.keys(record.syncedFrom ?? {});
      await Promise.all(groups.map((id) => sync(id, record.commit!, record.syncedFrom?.[id], merged, actor)));
    },
    async start(record: Kept, run: ChangeRun) {
      if (record.files.length && record.files.every(({ after }) => !after)) return;
      const left = record.apps.filter((id) => core.items.one('app', id));
      await Promise.all(left.map((id) => start(id, record.files, record, run)));
    },
  };
};
