import type { Me, Task } from '@labstead/protocol';
import type { Core, Module, Tasks } from '../core.ts';
import { Problem } from '../problem.ts';
import { createAct } from './act.ts';
import { createAsk } from './ask.ts';
import { appOf } from './item.ts';
import { createTaskLogs } from './log.ts';
import { createLogRows } from './log-rows.ts';
import { createOwnActions } from './own.ts';
import { createTaskRows } from './rows.ts';
import { createFinder } from './source.ts';
import { createWork } from './work.ts';

const DAY = 86_400_000;
const KEEP_DAYS = 90;
const MOST_SHOWN = 100;

export const createTasks = (core: Core): Tasks & { module: Module } => {
  const rows = createTaskRows(core.db);
  const logs = createTaskLogs(core, createLogRows(core.db));
  const work = createWork(core, rows, logs);
  const own = createOwnActions(core);
  const finder = createFinder(core, own);
  let daily: NodeJS.Timeout | undefined;

  const appFor = ({ on }: Task) =>
    on === undefined ? undefined : on.kind === 'app' ? on.id : appOf(core.items.one(on.kind, on.id));
  const sees = (me: Me, { by, on }: Task) => {
    if (by.id === me.id) return true;
    const item = on && core.items.one(on.kind, on.id);
    if (item) return core.access.sees(me, item);
    return me.apps === null && (!on || core.access.seesKind(me, on.kind));
  };
  const view = (me: Me, task: Task): Task | null => {
    if (!sees(me, task)) return null;
    const { result, log, ...rest } = task;
    return {
      ...rest,
      ...(result !== undefined && task.by.id === me.id && { result }),
      ...(log && logs.sees(me, log.id) && { log }),
    };
  };
  const need = (id: string, me: Me): Task => {
    const task = work.get(id);
    if (!task || !sees(me, task)) throw new Problem(404, 'missing', 'This task does not exist');
    return task;
  };
  const may = (me: Me, task: Task) => core.access.rule(me, work.permissionOf(task.id), appFor(task)) === 'allow';

  const prune = () => {
    rows.prune(Date.now() - KEEP_DAYS * DAY);
    logs.prune();
  };

  const tasks: Tasks & { module: Module } = {
    ...{ start: work.start, get: work.get, list: work.list, wait: work.wait },
    act: createAct(core, work, finder, own),
    ask: createAsk(core, finder),
    ...{ offer: own.offer, offers: own.list },
    ...{
      print: work.print,
      part: work.part,
      log: logs.about,
      lastLines: logs.last,
      seesLog: logs.sees,
      fill: logs.fill,
    },
    module: {
      name: 'tasks',
      start() {
        prune();
        daily = setInterval(prune, DAY).unref();
      },
      stop() {
        clearInterval(daily);
        work.close();
      },
    },
  };
  work.load();

  core.live.source('tasks', () => {
    const since = Date.now() - DAY;
    return tasks
      .list()
      .filter(({ ended }) => ended === null || ended > since)
      .slice(0, MOST_SHOWN);
  });
  core.live.shape('tasks', ({ me }, task) => view(me, task));
  core.api.handle({
    'actions.run': (input, who) => tasks.act(input, who),
    'questions.ask': (input, who) => tasks.ask(input, who),
    'tasks.stop': ({ id }, { me }) => {
      const task = need(id, me);
      if (task.by.id !== me.id && !may(me, task))
        throw new Problem(403, 'blocked', `${me.name} is not allowed to stop this`);
      work.stop(id);
    },
    'tasks.log': ({ id, after, limit }, { me }) => {
      if (!logs.sees(me, id)) throw new Problem(404, 'missing', 'This log does not exist');
      return logs.page(id, after, limit);
    },
    'tasks.approve': ({ id, yes }, { me }) => {
      const task = need(id, me);
      if (me.kind !== 'user' || !may(me, task))
        throw new Problem(403, 'blocked', `${me.name} is not allowed to approve this`);
      return work.answer(id, yes, me);
    },
  });
  return tasks;
};
