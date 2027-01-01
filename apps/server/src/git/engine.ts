import { posix } from 'node:path';
import type { app, Change } from '@labstead/sdk';
import type { Actor, ChangeOrder, ChangePlan, ChangeRecord, ChangeRun, Changes, Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { product } from '../product.ts';
import { type Checkouts, createCheckouts } from './checkout.ts';
import { expectedDowntime } from './downtime.ts';
import { askSetup, createDrafting, type Draft, type Part, type RepoDraft, targetOf } from './draft.ts';
import { createFollowing, watchDowntime } from './follow.ts';
import { hideSecrets, restoreSecrets } from './hide.ts';
import { merge3 } from './lines.ts';
import { createLocks } from './locks.ts';
import { type PartPlaces, placesOf, renewEdits } from './places.ts';
import { createRecords, type Kept, plain, type Records } from './records.ts';
import type { GitRepos } from './repos.ts';

const ATTEMPTS = 3;

export interface Engine extends Omit<Changes, 'files'> {
  records: Records;
  checkouts: Checkouts;
  settle(record: Kept): Promise<void>;
  resume(): void;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'change';
const inRepo = ({ checkout }: RepoDraft, path: string) => (checkout ? posix.relative(checkout.folder, path) : path);
const wordOf = (record: Kept) => record.pull?.name ?? 'pull request';
const firstUp = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const placeOf = (record: Kept) => ({ connection: record.connection!, repo: record.repoName! });

export const createEngine = (core: Core, repos: GitRepos): Engine => {
  const log = core.log('changes');
  const records = createRecords(core);
  const checkouts = createCheckouts(core);
  const draft = createDrafting(core, repos, checkouts);
  const following = createFollowing(core, checkouts);
  const locked = createLocks();
  const settling = new Map<string, Promise<void>>();
  const merging = new Set<string>();

  const appsOf = (order: ChangeOrder, { parts }: Pick<Draft, 'parts'>) => {
    const ids = parts.map(({ app }) => app.id);
    if (order.files)
      for (const one of core.items.all<typeof app>('app')) {
        const own = [one.file, one.repoPath].filter((path) => path !== undefined);
        if (order.files.some((file) => own.some((path) => file.path === path || file.path.startsWith(`${path}/`))))
          ids.push(one.id);
      }
    return [...new Set(ids)];
  };
  const fill = (order: ChangeOrder): ChangeOrder => {
    if (!order.files) return order;
    const files = order.files.map((file) => {
      const { text: after, lost } = restoreSecrets(file.after, file.before);
      if (lost.length) throw new Problem(422, 'hidden', `The value of ${lost[0]} is hidden. Enter it again`);
      return { ...file, after };
    });
    return { ...order, files };
  };
  const mine = async (order: ChangeOrder, actor: Actor) => {
    const filled = fill(order);
    return { filled, made: await draft(filled, actor) };
  };
  const check = ({ faults }: Draft) => {
    const [fault] = faults;
    if (fault)
      throw new Problem(
        422,
        'fault',
        `${posix.basename(fault.path)}${fault.line ? `, line ${fault.line}` : ''}: ${fault.text}`,
      );
  };
  const again = async (order: ChangeOrder, made: Draft, actor: Actor): Promise<Draft> => {
    if (!order.files) return draft(order, actor);
    const { repo } = made;
    const files = await Promise.all(
      made.files.map(async (file) => {
        const now = await repos.read(repo!.address, inRepo(repo!, file.path), repo!.branch);
        const after = merge3(file.before, file.after, now);
        if (after === null) throw new Problem(409, 'changed', `${file.path} changed in the meantime`);
        return { ...file, before: now, after };
      }),
    );
    return { ...made, files };
  };

  const print = ({ task }: ChangeRun, text: string) => task && core.tasks.print(task, text);
  const textOf = (record: Kept) => {
    const lines = record.order.text ? [record.order.text, ''] : [];
    return [...lines, `Requested by ${record.by.name} in ${product.name}.`].join('\n');
  };
  const writesOf = ({ files }: Draft, repo: RepoDraft) =>
    files.map(({ path, before, after }) => ({ path: inRepo(repo, path), before: before || null, text: after || null }));

  const store = async (record: Kept, first: Draft, run: ChangeRun): Promise<'committed' | 'proposed'> => {
    let made = first;
    let { way } = made;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const repo = made.repo!;
      const name = repo.place.pulls;
      const proposes = way === 'pull' && name !== null;
      const branch = proposes
        ? `${product.id}/${slug(record.title)}-${record.id}${attempt > 1 ? `-${attempt}` : ''}`
        : repo.branch;
      run.step?.(proposes ? `Opening ${name}…` : 'Committing…');
      const written = await repos.commit(
        repo.place,
        {
          branch,
          ...(proposes ? { from: repo.branch } : {}),
          message: `${record.title}\n\n${textOf(record)}`,
          files: writesOf(made, repo),
          author: { name: record.by.name, email: `${product.id}@localhost` },
        },
        run,
      );
      if ('refused' in written) {
        if (written.refused === 'protected' && !name)
          throw new Problem(
            409,
            'protected',
            `The branch ${repo.branch} of ${repo.place.repo} does not accept the commit${written.why ? `: ${written.why}` : ''}`,
          );
        if (written.refused === 'protected' && !proposes) way = 'pull';
        else {
          repos.forget(repo.place);
          made = await again(record.order, made, run);
          check(made);
        }
        continue;
      }
      const facts = {
        files: made.files,
        repo: repo.address,
        repoName: repo.place.repo,
        connection: repo.place.connection,
        into: repo.branch,
        branch,
        checkout: repo.checkout,
      };
      if (!proposes) {
        print(run, `Committed ${written.id.slice(0, 8)} to ${repo.place.repo}, branch ${branch}`);
        records.save(record, { ...facts, way, commit: written.id, link: written.link });
        return 'committed';
      }
      const pull = await repos.propose(
        repo.place,
        { branch, into: repo.branch, title: record.title, text: textOf(record) },
        run,
      );
      print(run, `Opened ${name} ${pull.id}: ${pull.link}`);
      records.save(record, { ...facts, way, state: 'open', link: pull.link, pull: { ...pull, name } });
      return 'proposed';
    }
    throw new Problem(409, 'changed', 'The files keep changing. Try again later');
  };

  const follow = async (record: Kept, run: ChangeRun): Promise<ChangeRecord> => {
    const stop = watchDowntime(core, record.apps);
    try {
      if (record.commit) {
        records.save(record, { state: 'syncing' });
        run.step?.('Rolling out…');
        run.stage?.('sync', 'busy');
        await following.sync(record, Date.now() - 1000, run);
        run.stage?.('sync', 'done');
      }
      records.save(record, { state: 'starting' });
      run.step?.('Starting…');
      run.stage?.('start', 'busy');
      if (record.type !== 'remove') await following.start(record, run);
      run.stage?.('start', 'done');
      run.step?.('Running');
      records.save(record, { state: 'done', ended: Date.now(), down: stop(), fault: undefined });
      if (record.undoes) {
        const undone = records.get(record.undoes);
        if (undone) records.save(undone, { undone: Date.now() });
      }
      return plain(record);
    } catch (error) {
      records.save(record, { state: 'failed', ended: Date.now(), down: stop(), fault: messageOf(error) });
      throw error;
    }
  };

  const planPart = async (part: Part, places: PartPlaces, run: ChangeRun) => {
    const [edit = part.edit] = renewEdits(core, [part.edit], places);
    const item = core.items.one(edit.kind ?? 'app', edit.id) ? targetOf(core, edit).item : part.item;
    const { files } = await askSetup<{ files: Change[] }>(
      core,
      part.source,
      'plan',
      { item, change: edit.change },
      run,
    );
    return { item, files: files.filter(({ before, after }) => before !== after) };
  };
  const applyDirect = async (record: Kept, made: Draft, run: ChangeRun) => {
    run.step?.('Saving…');
    const written = new Set<string>();
    for (const part of made.parts) {
      const { source, edit } = part;
      const spots = part.files.map(({ path }) => `${source.connection} ${path}`);
      const { item, files } = spots.some((spot) => written.has(spot)) ? await planPart(part, record.places, run) : part;
      await askSetup(core, source, 'apply', { item, change: edit.change, files }, run, 15 * 60_000);
      for (const spot of spots) written.add(spot);
    }
    if (made.checkout) {
      const paths = made.files.map(({ path }) => path);
      const saved = await checkouts.record(made.checkout, paths, record.title, run).catch(() => false);
      if (!saved)
        log.warn('The change was applied, but not committed on the machine', { folder: made.checkout.folder });
    }
  };

  const run = async (order: ChangeOrder, options: ChangeRun, undoes?: string): Promise<ChangeRecord> => {
    const { filled, made } = await mine(order, options);
    check(made);
    const record = records.add({
      title: filled.title,
      type: filled.type,
      apps: appsOf(filled, made),
      edits: filled.edits ?? [],
      files: made.files,
      by: { id: options.me.id, name: options.me.person?.name ?? options.me.name, kind: options.me.kind },
      way: made.way,
      state: 'writing',
      task: options.task,
      order: filled,
      back: made.back,
      places: placesOf(core, filled.edits ?? []),
      undoes,
      ...(made.repo ? { syncedFrom: following.revisions(appsOf(filled, made), made.repo.address, made.files) } : {}),
    });
    options.stage?.('write', 'busy');
    try {
      const key = made.repo
        ? `${made.repo.place.connection}/${made.repo.place.repo}`
        : made.parts.map(({ app }) => app.id).join();
      const result = await locked(key, async () => {
        if (made.repo) return store(record, made, options);
        await applyDirect(record, made, options);
        return 'applied' as const;
      });
      options.stage?.('write', 'done');
      if (result === 'proposed') return filled.merge ? await merge(record.id, options) : plain(record);
    } catch (error) {
      if (record.state === 'writing')
        records.save(record, { state: 'failed', ended: Date.now(), fault: messageOf(error) });
      throw error;
    }
    return follow(record, options);
  };

  const need = (id: string) => {
    const record = records.get(id);
    if (!record) throw new Problem(404, 'missing', 'This change no longer exists');
    return record;
  };
  const reopen = async (record: Kept, options: ChangeRun) => {
    options.step?.('Planning again…');
    const old = record.pull!;
    const { order, files, places } = record;
    const edits = renewEdits(core, order.edits ?? [], places);
    const made = await draft(order.files ? { ...order, files } : { ...order, edits }, options);
    const fresh = order.files ? await again(order, made, options) : made;
    check(fresh);
    await store(record, { ...fresh, way: 'pull' }, options);
    await repos.close(placeOf(record), old.id, options).catch(() => {});
  };
  const merge: Changes['merge'] = (id, options) =>
    locked(`merge/${id}`, async () => {
      const record = need(id);
      if (record.state !== 'open' || !record.pull)
        throw new Problem(409, 'state', 'This change does not wait for a merge');
      try {
        let found = await repos.pull(placeOf(record), record.pull.id, options);
        if (found.state === 'open' && found.merges === 'conflict') {
          await reopen(record, options);
          found = await repos.pull(placeOf(record), record.pull.id, options);
        }
        if (found.state === 'closed') {
          records.save(record, { state: 'closed', ended: Date.now() });
          throw new Problem(409, 'closed', `${firstUp(wordOf(record))} ${record.pull.id} was closed`);
        }
        let { commit } = found;
        if (found.state === 'open') {
          if (found.merges === 'blocked')
            throw new Problem(409, 'blocked', found.why ?? `This ${wordOf(record)} cannot be merged yet`);
          records.save(record, { state: 'merging', task: options.task });
          options.step?.('Merging…');
          ({ commit } = await repos.merge(placeOf(record), record.pull.id, options));
          print(options, `Merged ${wordOf(record)} ${record.pull.id} as ${commit.slice(0, 8)}`);
        }
        records.save(record, {
          state: 'merging',
          commit,
          task: options.task,
          pull: { ...record.pull, blocked: undefined },
        });
        repos.forget(placeOf(record));
      } catch (error) {
        if (!record.ended)
          records.save(record, { state: 'open', pull: { ...record.pull!, blocked: messageOf(error) } });
        throw error;
      }
      return follow(record, options);
    });

  const startTask = (
    title: string,
    type: ChangeOrder['type'],
    apps: string[],
    me: ChangeRun['me'],
    work: (options: ChangeRun) => Promise<ChangeRecord>,
  ) => {
    const app = apps[0] && core.items.one('app', apps[0]);
    return core.tasks.start({
      what: title,
      kind: type === 'update' ? 'update' : type === 'install' ? 'install' : 'change',
      by: me,
      ...(app ? { on: { kind: 'app', id: app.id, name: app.name } } : {}),
      timeoutMs: 40 * 60_000,
      run: async ({ id, signal, step, note }) => {
        const { id: change, state, link, pull } = await work({ me, task: id, signal, step, note } as ChangeRun);
        return { change, state, link, pull };
      },
    });
  };

  const settle = (record: Kept): Promise<void> => {
    const busy = settling.get(record.id);
    if (busy) return busy;
    const work = (async () => {
      const found = await repos.pull(placeOf(record), record.pull!.id);
      const now = records.get(record.id);
      if (now?.state !== 'open' || merging.has(now.id)) return;
      if (found.state === 'open') {
        const pull = {
          ...now.pull!,
          checks: found.checks,
          blocked: found.merges === 'blocked' ? found.why : undefined,
        };
        if (pull.checks !== now.pull!.checks || pull.blocked !== now.pull!.blocked) records.save(now, { pull });
      } else if (found.state === 'closed') records.save(now, { state: 'closed', ended: Date.now() });
      else {
        merging.add(now.id);
        startTask(now.title, now.type, now.apps, core.access.system('git'), (options) =>
          merge(now.id, options).finally(() => merging.delete(now.id)),
        );
      }
    })().finally(() => settling.delete(record.id));
    settling.set(record.id, work);
    return work;
  };

  const undo: Changes['undo'] = async (id, options) => {
    const record = need(id);
    if (record.undone) throw new Problem(409, 'undone', 'This change is already rolled back');
    if (record.state !== 'done' && record.state !== 'failed')
      throw new Problem(409, 'state', 'This change is not finished');
    const order = undoOrder(record);
    if (!order.edits?.length && !order.files?.length) throw new Problem(409, 'oneway', 'This change has no rollback');
    return run(order, options, record.id);
  };
  const undoOrder = (record: Kept): ChangeOrder => {
    const base = { title: `Roll back: ${record.title}`, type: 'undo' as const };
    if (!record.order.files) return { ...base, edits: renewEdits(core, record.back, record.places) };
    const files: Change[] = record.files.map((file) => ({ ...file, before: file.after, after: file.before }));
    return { ...base, files, ...(record.order.app ? { app: record.order.app } : {}) };
  };

  return {
    records,
    checkouts,
    async plan(order, me) {
      const { made } = await mine(order, { me });
      const open = core.access.rule(me, 'secrets') === 'allow';
      const shown = (text: string) => (open ? text : hideSecrets(text).text);
      return {
        way: made.way,
        ...(made.repo ? { pulls: made.repo.place.pulls } : {}),
        files: made.files.map((file) => ({ ...file, before: shown(file.before), after: shown(file.after) })),
        faults: made.faults,
        restarts: made.restarts,
        down: made.restarts
          ? expectedDowntime(
              core,
              records,
              made.parts.map(({ app }) => app),
            )
          : 0,
      } satisfies ChangePlan;
    },
    run: (order, options) => run(order, options),
    start: (order, me) =>
      startTask(
        order.title,
        order.type,
        [
          ...(order.edits ?? []).map(({ id, kind }) =>
            kind === 'part' ? (core.items.one('part', id)?.app ?? '') : id,
          ),
          order.app ?? '',
        ].filter(Boolean),
        me,
        (options) => run(order, options),
      ),
    merge,
    async close(id, me) {
      const record = need(id);
      if (record.state !== 'open' || !record.pull)
        throw new Problem(409, 'state', 'This change does not wait for a merge');
      await repos.close(placeOf(record), record.pull.id, { me });
      records.save(record, { state: 'closed', ended: Date.now() });
    },
    undo,
    get: (id) => {
      const record = records.get(id);
      return record && plain(record);
    },
    list: (filter) => records.list(filter).map(plain),
    settle,
    resume() {
      for (const record of records.list({ open: true })) {
        if (record.state === 'open') continue;
        if (record.state === 'merging' && !record.commit) records.save(record, { state: 'open' });
        else if (record.commit)
          startTask(record.title, record.type, record.apps, core.access.system('git'), (options) =>
            follow(record, options),
          );
        else records.save(record, { state: 'failed', ended: Date.now(), fault: 'The site stopped during this change' });
      }
    },
  };
};
