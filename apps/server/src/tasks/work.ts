import { randomUUID } from 'node:crypto';
import type { LineLevel, Me, Task } from '@labstead/protocol';
import type { Permission } from '@labstead/sdk';
import type { Core, Tasks } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { appOf } from './item.ts';
import type { TaskLogs } from './log.ts';
import type { TaskRows } from './rows.ts';

type Start = Parameters<Tasks['start']>[0];
interface Live {
  task: Task;
  by: Me;
  permission: Permission;
  controller: AbortController;
  answer: PromiseWithResolvers<boolean>;
  ended: PromiseWithResolvers<Task>;
  telling?: NodeJS.Timeout;
  printing?: NodeJS.Timeout;
  log: { id: string; about: NonNullable<Task['on']>[] };
  part?: string;
  label: string;
}

const DEFAULT_LIMIT = 10 * 60_000;
const APPROVAL_LIMIT = 24 * 3_600_000;
const TELL_MS = 150;
const PRINT_MS = 350;
const MOST_STEPS = 200;
const MOST_KEPT = 300;
const LARGEST_RESULT = 64 * 1024;
const LONGEST = 500;

class Stopped extends Error {}

const short = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text);
const small = (result: unknown) => {
  const text = result === undefined ? undefined : JSON.stringify(result);
  return text === undefined || text.length > LARGEST_RESULT ? undefined : (JSON.parse(text) as unknown);
};

export const createWork = (core: Core, rows: TaskRows, logs: TaskLogs) => {
  const live = new Map<string, Live>();
  const kept = new Map<string, Task>();

  const tell = (one: Live) => {
    one.telling ??= setTimeout(() => tellNow(one), TELL_MS).unref();
  };
  const tellNow = (one: Live) => {
    clearTimeout(one.telling);
    clearTimeout(one.printing);
    one.telling = undefined;
    one.printing = undefined;
    const task = structuredClone(one.task);
    kept.delete(task.id);
    kept.set(task.id, task);
    for (const id of kept.keys()) {
      if (kept.size <= MOST_KEPT) break;
      if (!live.has(id)) kept.delete(id);
    }
    core.live.put('tasks', [task]);
    core.bus.emit('task', { task });
  };
  const print = (one: Live, text: string, level?: LineLevel) => {
    const { task, log, by } = one;
    if (task.ended !== null) return;
    const about = () =>
      log.about.map((on) => {
        const app = on.kind === 'app' ? on.id : appOf(core.items.one(on.kind, on.id));
        return { ...on, ...(app && { app }) };
      });
    const part = one.part ?? one.label;
    const added = logs.add({ id: log.id, about, by: by.id, part }, text, level);
    if (!added) return;
    task.log = added;
    one.printing ??= setTimeout(() => tellNow(one), PRINT_MS).unref();
  };
  const closeStep = (task: Task, state: 'done' | 'failed') => {
    const last = task.steps.at(-1);
    if (last?.state === 'busy') last.state = state;
  };

  const results = { done: 'done', failed: 'failed', declined: 'declined', stopped: 'failed' } as const;
  const finish = (
    one: Live,
    state: keyof typeof results,
    more: { fault?: string; note?: string; result?: unknown } = {},
  ) => {
    const { task } = one;
    if (task.ended !== null) return;
    const said = logs.lastError(one.log.id);
    if (task.log && state === 'failed' && more.fault && !said?.includes(more.fault)) print(one, more.fault, 'error');
    Object.assign(task, { state, ended: Date.now(), done: state === 'done' ? 1 : task.done });
    if (more.fault !== undefined) task.fault = short(more.fault);
    if (more.note !== undefined) task.note = short(more.note);
    if (more.result !== undefined) task.result = more.result;
    closeStep(task, state === 'done' ? 'done' : 'failed');
    live.delete(task.id);
    logs.close(one.log.id, state !== 'done');
    rows.save(task);
    tellNow(one);
    const note = task.fault ?? task.note;
    core.audit.add({
      who: one.by,
      what: task.what,
      ...(task.on ? { on: task.on } : {}),
      result: results[state],
      ...(state === 'stopped' ? { note: note ?? 'Stopped' } : note ? { note } : {}),
    });
    one.ended.resolve(structuredClone(task));
  };

  async function approval(one: Live): Promise<boolean> {
    const timer = setTimeout(() => {
      finish(one, 'declined', { note: 'No answer within 24 hours' });
      one.answer.resolve(false);
    }, APPROVAL_LIMIT).unref();
    try {
      return await one.answer.promise;
    } finally {
      clearTimeout(timer);
    }
  }

  async function perform(one: Live, { run, timeoutMs = DEFAULT_LIMIT, approval: waits }: Start): Promise<void> {
    const { task, controller } = one;
    if (waits && !(await approval(one))) return;
    if (task.ended !== null) return;
    task.state = 'busy';
    rows.save(task);
    tellNow(one);
    const timer = setTimeout(
      () => controller.abort(new Problem(504, 'timeout', 'This took too long and was stopped')),
      Math.min(timeoutMs, 2 ** 31 - 1),
    ).unref();
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    aborted.catch(() => {});
    try {
      const work = run({
        id: task.id,
        signal: controller.signal,
        step(text, done) {
          if (task.ended !== null) return;
          if (text !== task.log?.last) one.label = short(text).replace(/…$/, '');
          const last = task.steps.at(-1);
          if (last?.text !== short(text)) {
            closeStep(task, 'done');
            if (task.steps.length >= MOST_STEPS) task.steps.shift();
            task.steps.push({ text: short(text), time: Date.now(), state: 'busy' });
          }
          if (done !== undefined) task.done = Math.min(1, Math.max(0, Number.isFinite(done) ? done : 0));
          tell(one);
        },
        note(text) {
          if (task.ended !== null) return;
          task.note = short(text);
          tell(one);
        },
      });
      finish(one, 'done', { result: small(await Promise.race([work, aborted])) });
    } catch (error) {
      if (controller.signal.reason instanceof Stopped) finish(one, 'stopped');
      else finish(one, 'failed', { fault: messageOf(error) });
    } finally {
      clearTimeout(timer);
    }
  }

  const need = (id: string): Live => {
    const one = live.get(id);
    if (!one) throw new Problem(409, 'ended', 'This has already ended');
    return one;
  };

  return {
    start(input: Start): Task {
      const { what, kind, by, on, action, plugin, input: given, approval: waits, permission = 'change' } = input;
      if (core.config.readOnly && kind !== 'scan' && kind !== 'assistant')
        throw new Problem(403, 'readonly', 'Read-only mode is on');
      const task: Task = {
        ...{ id: randomUUID(), what, kind, by: { id: by.id, name: by.name, kind: by.kind } },
        ...(on ? { on } : {}),
        ...(action ? { action } : {}),
        ...(plugin ? { plugin } : {}),
        ...(given && Object.keys(given).length > 0 ? { input: given } : {}),
        ...{ state: waits ? 'approval' : 'busy', steps: [], done: null, started: Date.now(), ended: null },
      };
      const one: Live = {
        ...{ task, by, permission, controller: new AbortController() },
        label: '',
        log: input.log ?? { id: task.id, about: on ? [on] : [] },
        ...{ answer: Promise.withResolvers<boolean>(), ended: Promise.withResolvers<Task>() },
      };
      live.set(task.id, one);
      rows.save(task);
      tellNow(one);
      if (waits) core.audit.add({ who: by, what, ...(on ? { on } : {}), result: 'waiting' });
      void perform(one, input);
      return structuredClone(task);
    },
    print(id: string, text: string, level?: LineLevel) {
      const one = live.get(id);
      if (one) print(one, text, level);
    },
    part(id: string, name: string) {
      const one = live.get(id);
      if (one) one.part = name;
    },
    get: (id: string): Task | undefined => structuredClone(live.get(id)?.task ?? kept.get(id)) ?? rows.get(id),
    list: (): Task[] => [...kept.values()].toReversed(),
    find: (same: (task: Task) => boolean): Task | undefined => [...live.values()].map(({ task }) => task).find(same),
    async wait(id: string): Promise<Task> {
      const one = live.get(id);
      if (one) return one.ended.promise;
      const ended = kept.get(id) ?? rows.get(id);
      if (!ended) throw new Problem(404, 'missing', 'This task does not exist');
      return ended;
    },
    permissionOf: (id: string) => need(id).permission,
    stop(id: string) {
      const one = need(id);
      one.controller.abort(new Stopped('Stopped'));
      if (one.task.state !== 'approval') return;
      finish(one, 'stopped');
      one.answer.resolve(false);
    },
    answer(id: string, yes: boolean, me: Me): Task {
      const one = need(id);
      if (one.task.state !== 'approval') throw new Problem(409, 'answered', 'This was already answered');
      one.task.note = `${yes ? 'Approved' : 'Declined'} by ${me.name}`;
      if (!yes) finish(one, 'declined');
      else one.task.state = 'busy';
      one.answer.resolve(yes);
      return structuredClone(one.task);
    },
    load() {
      logs.restarted();
      for (const task of rows.open()) {
        Object.assign(task, { state: 'stopped', ended: Date.now(), note: 'The server was restarted' });
        closeStep(task, 'failed');
        rows.save(task);
      }
      for (const task of rows.recent(MOST_KEPT)) kept.set(task.id, task);
    },
    close() {
      for (const one of [...live.values()]) {
        Object.assign(one.task, { note: 'The server was stopped' });
        one.controller.abort(new Stopped('Stopped'));
        finish(one, 'stopped');
      }
      logs.stop();
    },
  };
};
export type Work = ReturnType<typeof createWork>;
