import type { CallInput, Me } from '@labstead/protocol';
import type { ChangeOrder, Changes, Core, Module } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { createEngine } from './engine.ts';
import { createHistory } from './history.ts';
import { createLabels } from './labels.ts';
import { createPublisher } from './publish.ts';
import { migrations } from './records.ts';
import { createRepos as createGitRepos, type GitRepos } from './repos.ts';
import { createRunning } from './running.ts';
import { createView, nameOf } from './view.ts';

const ASK_PULLS_MS = 60_000;

export const createRepos = (core: Core): GitRepos => createGitRepos(core);

export const createChanges = (core: Core): Changes & { module: Module } => {
  core.db.migrate(migrations);
  const log = core.log('changes');
  const engine = createEngine(core, core.repos as GitRepos);
  const view = createView(core, core.repos, engine);
  const running = createRunning(core, () => publisher.soon());
  const labels = createLabels(core, core.repos as GitRepos, () => publisher.soon());
  const publisher = createPublisher(core, engine, running, labels);
  const history = createHistory(core, core.repos as GitRepos, engine, running);

  const settingNames: Record<string, string> = {
    image: 'image',
    chart: 'chart',
    memory: 'memory',
    reserved: 'reserved memory',
    cpu: 'CPU',
    wait: 'health check',
    replicas: 'replicas',
    restart: 'restart rule',
    reach: 'exposure',
    machines: 'machines',
    storage: 'storage',
    variables: 'variables',
  };
  const orderOf = async ({ id, change, files }: CallInput<'apps.apply'>, me: Me): Promise<ChangeOrder> => {
    const name = nameOf(core, id);
    if (files)
      return { title: `Change files of ${name}`, type: 'settings', app: id, files: await view.changed(id, files, me) };
    const names = Object.keys(change!).map((key) => settingNames[key] ?? key);
    if (!names.length) throw new Problem(400, 'input', 'Nothing changes');
    return {
      title: `Change ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''} of ${name}`,
      type: 'settings',
      edits: [{ id, change: change! }],
    };
  };
  const startTask = (
    what: string,
    id: string,
    me: Me,
    work: (run: Parameters<Changes['run']>[1]) => ReturnType<Changes['run']>,
  ) =>
    core.tasks.start({
      what,
      kind: 'change',
      by: me,
      on: { kind: 'app', id, name: nameOf(core, id) },
      timeoutMs: 40 * 60_000,
      run: async ({ id: task, signal, step, note }) => {
        const {
          id: change,
          state,
          link,
          pull,
        } = await work({ me, task, signal, step, note } as Parameters<Changes['run']>[1]);
        return { change, state, link, pull };
      },
    });
  const recordOf = (app: string, id: string) => {
    const record = engine.get(id);
    if (!record?.apps.includes(app)) throw new Problem(404, 'missing', 'This change no longer exists');
    return record;
  };

  core.api.handle({
    'apps.setup': ({ id }, { me }) => view.setup(id, me),
    'apps.files': ({ id }, { me }) => view.files(id, me),
    'apps.plan': async (input, { me }) => engine.plan(await orderOf(input, me), me),
    'apps.apply': async (input, { me }) => {
      const [waiting] = engine.list({ app: input.id, open: true });
      if (waiting)
        throw new Problem(
          409,
          'waiting',
          `Another change of ${nameOf(core, input.id)} is not finished: ${waiting.title}`,
        );
      return engine.start(await orderOf(input, me), me);
    },
    'apps.merge': ({ id, change }, { me }) => {
      const { title, state } = recordOf(id, change);
      if (state !== 'open') throw new Problem(409, 'state', 'This change does not wait for a merge');
      return startTask(title, id, me, (run) => engine.merge(change, run));
    },
    'apps.close': async ({ id, change }, { me }) => {
      const { title, pull } = recordOf(id, change);
      await engine.close(change, me);
      core.audit.add({
        who: me,
        what: `Closed the ${pull?.name ?? 'pull request'} "${title}"`,
        on: { kind: 'app', id, name: nameOf(core, id) },
        result: 'done',
      });
    },
    'apps.changes': ({ id, days }) => history.read(id, days),
    'apps.undo': ({ id, change }, { me }) =>
      startTask(`Roll back ${nameOf(core, id)}`, id, me, (run) => history.undo(id, change, run)),
    'apps.reveal': async ({ id, name }, { me }) => {
      const on = { kind: 'app', id, name: nameOf(core, id) };
      try {
        const value = await view.reveal(id, name, me);
        core.audit.add({ who: me, what: `Revealed ${name}`, on, result: 'done' });
        return value;
      } catch (error) {
        core.audit.add({ who: me, what: `Revealed ${name}`, on, result: 'failed', note: messageOf(error) });
        throw error;
      }
    },
  });

  let asking = false;
  const askPulls = async () => {
    if (asking) return;
    asking = true;
    try {
      for (const record of engine.records.list({ open: true }))
        if (record.state === 'open' && record.pull)
          await engine
            .settle(record)
            .catch((error: unknown) => log.debug('A pull request did not answer', { reason: messageOf(error) }));
    } finally {
      asking = false;
    }
  };
  let timer: NodeJS.Timeout | undefined;
  const stops: (() => void)[] = [];

  const module: Module = {
    name: 'changes',
    start() {
      engine.resume();
      stops.push(
        core.bus.on('change', () => publisher.soon()),
        core.bus.on('items', ({ kind, gone }) => {
          if (kind === 'part') running.look();
          if (kind === 'change') labels.look();
          if (kind === 'pullRequest' && gone.length) void askPulls();
        }),
      );
      timer = setInterval(() => void askPulls(), ASK_PULLS_MS).unref();
      publisher.soon();
    },
    stop() {
      clearInterval(timer);
      publisher.stop();
      for (const stop of stops) stop();
    },
  };
  return { ...engine, files: view.files, module };
};
