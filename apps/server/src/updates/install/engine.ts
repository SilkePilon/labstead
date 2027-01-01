import { randomUUID } from 'node:crypto';
import type { Me, UpdateFile, UpdateStep, Waiting } from '@labstead/protocol';
import {
  app as appKind,
  type Json,
  machine as machineKind,
  part as partKind,
  type SetupAnswer,
  update as updateKind,
} from '@labstead/sdk';
import type { Actor, ChangeRecord, Core } from '../../core.ts';
import { messageOf, Problem } from '../../problem.ts';
import type { Assessment, Pending } from '../checks/index.ts';
import { type Clock, HOUR, MINUTE, SECOND } from '../clock.ts';
import { Halt } from '../move/hands.ts';
import { type Mover, type Moving, moveKindOf } from '../move/index.ts';
import { layerOf } from '../rules/order.ts';
import type { Store } from '../store.ts';
import { appsOn, compare, measure, patience, troubleOf } from './measure.ts';
import { createRuns, editsOf, isBack, isLive, isOpen, type Member, type Run, type Runs, stepsOf } from './run.ts';

export interface EngineOptions {
  core: Core;
  store: Store;
  clock: Clock;
  mover: Mover;
  failure(): 'undo' | 'tell';
  parallel(): number;
  changed(run: Run): void;
  finished(run: Run): void;
  verifyFor?: number;
  lookEvery?: number;
}
export interface Order {
  pending: Pending;
  assessment: Assessment;
  card: Waiting;
  files?: UpdateFile[];
}

const settle = MINUTE;
const startWithin = 20 * MINUTE;
const attempts = 3;
const mostBreaks = 5;
const lost = new Set(['box', 'stopped', 'connect', 'refused', 'name', 'timeout', 'offline', 'part']);
const isBreak = (fault: unknown, reported = false) =>
  fault instanceof Problem && (lost.has(fault.code) || (reported && fault.code === 'missing'));
const isOwnFault = (fault: unknown, reported: boolean) =>
  fault instanceof Failed || (!reported && fault instanceof Problem && fault.status === 500 && !isBreak(fault));
const words: Record<UpdateStep['id'], string> = {
  write: 'Committing…',
  sync: 'Syncing…',
  stop: 'Stopping…',
  copy: 'Copying data…',
  install: 'Installing…',
  start: 'Starting…',
  verify: 'Verifying…',
};
const stageOfText = (text: string): UpdateStep['id'] | undefined =>
  /^(?:Downloading|Pulling)\b/.test(text)
    ? 'install'
    : /^(?:Stopping|Starting|Waiting for)\b/.test(text)
      ? 'start'
      : undefined;
class Failed extends Error {}
class Unknown extends Error {}
const knownWithin = 15 * MINUTE;
const goneAfter = 10 * MINUTE;

export const createEngine = ({
  core,
  store,
  clock,
  mover,
  failure,
  parallel,
  changed,
  finished,
  verifyFor = 30 * MINUTE,
  lookEvery = 15 * SECOND,
}: EngineOptions) => {
  const log = core.log('updates');
  const runs: Runs = createRuns(store, clock.now, {
    changed,
    begun(run, { name }) {
      if (run.task) core.tasks.part(run.task, run.state === 'undoing' ? 'Rollback' : name);
    },
  });
  const working = new Map<string, AbortController>();
  const turning = new Set<string>();
  const bornAt = Date.now();
  const resumed = new Map<string, number>();
  const breaks = new Map<string, number>();
  let stopped = false;

  const titleOf = ({ members }: Pick<Run, 'members'>) => {
    const [first] = members as [Member];
    const more = members.length > 1 ? ` and ${members.length - 1} more` : '';
    return `Update ${first.target.name}${more} to ${first.available}`;
  };
  const meOf = (run: Run): Me => core.access.me(run.by.id) ?? core.access.system('updates');

  const moveOf = ({ wanted, offer }: Pending): { move?: Moving } => {
    const [running] = wanted?.images ?? [];
    const [fresh] = offer?.images ?? [];
    const kind = running && offer && moveKindOf(running, offer.installed, offer.available);
    const part = running?.parts[0];
    if (!kind || !fresh || !part) return {};
    return { move: { kind, part, image: fresh.image, to: offer.available.split('.').map(Number) } };
  };
  const memberOf = ({ pending, assessment, card, files }: Order): Member => {
    const { wanted, offer, reported } = pending;
    const machines = reported
      ? [...new Set([...(reported.machines ?? []), ...(reported.machine ? [reported.machine] : [])])]
      : [];
    return {
      id: pending.id,
      tracked: pending.tracked,
      target: pending.target,
      type: pending.type,
      ...(pending.size && { size: pending.size }),
      installed: pending.installed,
      available: pending.available,
      releasedAt: pending.releasedAt,
      secure: assessment.needs.includes('security'),
      grade: assessment.grade,
      oneway: !assessment.undo,
      ...(wanted?.app && { app: wanted.app }),
      machines,
      images:
        offer?.images.flatMap(({ source, tag }) => {
          const running = wanted?.images.find((one) => one.source === source);
          return running
            ? [{ source, tag, before: { tag: running.tag, ...(running.digest && { digest: running.digest }) } }]
            : [];
        }) ?? [],
      layer: layerOf(pending),
      card,
      ...(offer?.chart && { chart: offer.chart.version }),
      edits: editsOf(pending),
      ...(files && { files }),
      ...(!files && moveOf(pending)),
      ...(reported && { reported: reported.id }),
    };
  };

  const end = (run: Run, state: 'installed' | 'failed' | 'rolledBack', problem?: string) => {
    run.state = state;
    run.endedAt = clock.now();
    if (run.liveAt) run.took ??= run.liveAt - run.startedAt;
    if (problem) run.problem = problem.length > 300 ? `${problem.slice(0, 299)}…` : problem;
    runs.save(run);
    const [first] = run.members as [Member];
    const on = { kind: first.target.kind === 'site' ? 'app' : first.target.kind, on: first.target.id };
    if (state === 'installed') core.alerts.clear('updates.failed', first.id);
    else
      core.alerts.raise({
        id: `updates.failed.${first.id}`,
        rule: 'updates.failed',
        tone: state === 'failed' ? 'bad' : 'look',
        title: state === 'failed' ? `Update of ${first.target.name} failed` : `${first.target.name} was rolled back`,
        ...(run.problem && { why: run.problem }),
        ...on,
        ...(first.app && { app: first.app }),
        opens: `updates/${first.id}`,
      });
    core.audit.add({
      who: run.by,
      what: titleOf(run),
      on: { kind: on.kind, id: first.target.id, name: first.target.name },
      result: state === 'installed' ? 'done' : 'failed',
      ...(run.problem && { note: run.problem }),
    });
    finished(run);
  };

  interface Task {
    id: string;
    signal: AbortSignal;
    step(text: string, done?: number): void;
  }
  const say = (run: Run, task: Task, id: UpdateStep['id']) => {
    const direct = run.steps.some((step) => step.id === 'install') && run.steps.some((step) => step.id === 'write');
    task.step(direct && id === 'write' ? 'Editing file…' : direct && id === 'install' ? 'Downloading…' : words[id]);
  };
  const begin = (run: Run, task: Task, id: UpdateStep['id']) => {
    say(run, task, id);
    runs.step(run, id, 'busy');
  };

  const take = (run: Run, record: ChangeRecord) => {
    run.change = record.id;
    run.files = record.files.map(({ path, before, after }) => ({ path, before, after }));
    if (record.link) run.link = record.link;
    run.down = record.down;
  };
  const recordFor = (run: Run) =>
    core.changes
      .list({ since: run.startedAt - MINUTE })
      .find((record) =>
        run.change ? record.id === run.change : record.task !== undefined && record.task === run.task,
      );
  const closed = (record: ChangeRecord) => ['done', 'failed', 'closed'].includes(record.state);
  const followed = (id: string, signal: AbortSignal) =>
    new Promise<ChangeRecord>((resolve, reject) => {
      const now = core.changes.get(id);
      if (now && closed(now)) return resolve(now);
      const off = core.bus.on('change', ({ change }) => {
        if (change.id !== id || !closed(change)) return;
        done();
        resolve(change);
      });
      const stop = () => {
        done();
        reject(signal.reason);
      };
      const done = () => {
        off();
        signal.removeEventListener('abort', stop);
      };
      signal.addEventListener('abort', stop, { once: true });
    });

  const moving = ({ members }: Run) => members.find((member) => member.move);
  const copy = async (run: Run, task: Task) => {
    const member = moving(run)!;
    const move = member.move!;
    const actor = { me: meOf(run), task: task.id, signal: task.signal };
    const again = run.state === 'copying';
    run.state = 'copying';
    run.steps = stepsOf('move');
    run.attempts++;
    run.task = task.id;
    runs.save(run);
    if (again) {
      await mover.release(move, actor).catch(() => undefined);
      await mover.clean(move, actor);
      if (run.attempts > attempts) throw new Halt('The copy was interrupted too often');
    }
    let at: UpdateStep['id'] = 'stop';
    runs.step(run, at, 'busy');
    let told = '';
    const added = await mover.before(move, actor, (text, done) => {
      task.step(text, done);
      if (/^(Closing|Writing)/.test(text)) at = 'stop';
      else if (/^(Copying|Comparing|Finishing)/.test(text)) at = 'copy';
      runs.step(run, at, 'busy', text);
      if (text !== told) core.tasks.print(task.id, text.replace(/…$/, ''));
      told = text;
    });
    runs.step(run, 'copy', 'done');
    if (!added.length) return;
    const { setup } = await readSetup(move.part, actor);
    const names = new Set(added.map(({ name }) => name));
    const variables = [...(setup.variables ?? []).filter(({ name }) => !names.has(name)), ...added];
    member.edits = member.edits.map((edit) => ({ ...edit, change: { ...edit.change, variables } }));
    runs.save(run);
  };
  const readSetup = async (part: string, actor: Actor): Promise<SetupAnswer> => {
    const source = core.plugins.able('part', part, 'setup');
    const item = source && core.items.view('part', part, source.connection);
    if (!source || !item) throw new Halt('The settings of this container cannot be changed from here');
    return core.plugins.call<SetupAnswer>(source.connection, ['setup', 'read'], { item } as unknown as Json, actor);
  };
  const settleMove = async (run: Run, task: Task) => {
    const member = moving(run);
    if (!member?.move) return;
    const actor = { me: meOf(run), task: task.id, signal: task.signal };
    const until = clock.now() + startWithin;
    for (;;) {
      try {
        const text = await mover.after(member.move, actor);
        core.tasks.print(task.id, text);
        runs.step(run, 'copy', 'done', text);
        break;
      } catch (fault) {
        if (clock.now() >= until || task.signal.aborted)
          throw new Failed(
            fault instanceof Halt ? `${fault.message}${fault.detail ? `: ${fault.detail}` : ''}` : messageOf(fault),
          );
        await clock.wait(Math.min(lookEvery, 5 * SECOND), task.signal);
      }
    }
    const others = core.items
      .all(partKind)
      .filter((part) => part.app === member.app && part.id !== member.move!.part && part.state !== 'stopped');
    for (const part of others) {
      const who = { me: core.access.system('updates'), site: 'home' };
      const done = core.tasks
        .act({ action: 'restart', kind: 'part', id: part.id, input: {} }, who)
        .then(({ id }) => core.tasks.wait(id));
      await done.catch(() => undefined);
    }
    run.before = { ...run.before!, ...(await measure(core, run.before!.apps, clock.now())), ...keepOld(run.before!) };
  };
  const keepOld = ({ memory, errors, response, up, apps }: NonNullable<Run['before']>) => ({
    ...(memory !== undefined && { memory }),
    ...(errors !== undefined && { errors }),
    ...(response !== undefined && { response }),
    up,
    apps,
  });

  const write = async (run: Run, task: Task) => {
    run.state = 'writing';
    run.attempts++;
    run.task = task.id;
    begin(run, task, 'write');
    const title = titleOf(run);
    const text = run.members
      .map(({ target, installed, available }) => `${target.name}: ${installed} to ${available}`)
      .join('\n');
    const files = run.members.flatMap((member) => member.files ?? []);
    const edits = files.length ? [] : run.members.flatMap((member) => member.edits);
    const [first] = run.members as [Member];
    if (!edits.length && !files.length)
      throw new Failed('Nothing to change. The container was replaced in the meantime');
    const record = await core.changes.run(
      {
        title,
        type: 'update',
        text,
        ...(files.length ? { files, ...(first.app && { app: first.app }) } : { edits }),
        ...((run.automatic || moving(run)) && { merge: true }),
      },
      {
        me: meOf(run),
        task: task.id,
        signal: task.signal,
        step(text, done) {
          if (moving(run) || !run.steps.some(({ id }) => id === 'install')) return;
          const id = stageOfText(text);
          if (!id) return;
          if (run.steps.find((step) => step.id === id)?.state !== 'busy') begin(run, task, id);
          task.step(words[id], done);
        },
        stage(stage, state) {
          const git = run.steps.some(({ id }) => id === 'sync');
          const id = moving(run) ? 'start' : stage === 'sync' && !git ? 'install' : stage;
          if (state === 'busy') {
            if (stage === 'start') run.state = 'starting';
            begin(run, task, id);
          } else if (!moving(run)) runs.step(run, id, 'done');
        },
      },
    );
    take(run, record);
    return record;
  };

  const appsRun = ({ members }: Run) =>
    members.every(({ app }) => app && core.items.one(appKind, app)?.state === 'running');
  const live = async (run: Run, signal: AbortSignal, done = false) => {
    const until = clock.now() + startWithin;
    const isChart = run.members.every((member) => member.chart);
    while (!isLive(core, run) && !(isChart && done && appsRun(run))) {
      if (clock.now() >= until) throw new Failed('The new version did not start in time');
      await clock.wait(lookEvery, signal);
    }
  };

  const isKnown = ({ app, reported, machines }: Member, waited: number, since: number) => {
    const isFresh = (item: { seen: number } | undefined) => item !== undefined && item.seen >= since;
    if (reported) {
      const places = machines.map((id) => core.items.one(machineKind, id));
      return isFresh(core.items.one(updateKind, reported)) || (waited >= goneAfter && places.every(isFresh));
    }
    const parts = core.items.all(partKind).filter((part) => part.app === app);
    return isFresh(core.items.one(appKind, app!)) && parts.length > 0 && parts.every(isFresh);
  };
  const untilKnown = async (run: Run, task: Task, since: number) => {
    const begun = clock.now();
    while (!run.members.every((member) => isKnown(member, clock.now() - begun, since))) {
      if (clock.now() - begun >= knownWithin) throw new Unknown('The result is unknown after a restart of the site');
      await clock.wait(Math.min(lookEvery, 5 * SECOND), task.signal);
    }
  };

  const verify = async (run: Run, task: Task) => {
    run.state = 'verifying';
    run.liveAt ??= clock.now();
    begin(run, task, 'verify');
    const before = run.before!;
    const machines = run.members.flatMap((member) => member.machines);
    const until = run.liveAt + verifyFor;
    let since: number | undefined;
    while (clock.now() < until) {
      const trouble = troubleOf(core, before, machines);
      if (!trouble) since = undefined;
      else {
        since ??= clock.now();
        if (trouble.sure || clock.now() - since >= patience) throw new Failed(trouble.text);
      }
      const wait = Math.min(lookEvery, until - clock.now());
      if (wait > 0) await clock.wait(wait, task.signal);
    }
    const last = troubleOf(core, before, machines);
    if (last) throw new Failed(last.text);
    const after = await measure(
      core,
      before.apps,
      clock.now(),
      Math.min(HOUR, Math.max(MINUTE, clock.now() - run.liveAt)),
    );
    run.effect = effectOf(run, after);
    const worse = compare(before, after);
    if (worse) throw new Failed(worse);
    runs.step(run, 'verify', 'done', 'No new errors');
    core.tasks.print(
      task.id,
      `No new errors within ${verifyFor < MINUTE ? `${Math.round(verifyFor / SECOND)} s` : `${Math.round(verifyFor / MINUTE)} min`}`,
    );
  };
  const effectOf = ({ before }: Run, after: NonNullable<Run['before']>): Run['effect'] => ({
    ...(before?.memory && after.memory && { memory: [before.memory, after.memory] as [number, number] }),
    ...(before?.errors !== undefined &&
      after.errors !== undefined && { errors: [before.errors, after.errors] as [number, number] }),
    ...(before?.response && after.response && { response: [before.response, after.response] as [number, number] }),
  });

  const told = (run: Run, task: Task) => (text: string, done?: number) => {
    task.step(text, done);
    runs.step(run, 'install', 'busy', text);
  };

  const byPlugin = async (run: Run, task: Task) => {
    const [member] = run.members as [Member];
    const item = core.items.one(updateKind, member.reported!);
    const source = item && core.plugins.able('update', item.id, 'updates');
    if (!item || !source) throw new Failed('This update is no longer offered');
    run.state = 'writing';
    run.attempts++;
    run.task = task.id;
    begin(run, task, 'install');
    const target = item.machine ? core.items.view('machine', item.machine, source.connection) : undefined;
    const args = {
      update: core.items.view('update', item.id, source.connection) ?? item,
      ...(target && { item: target }),
    };
    await core.plugins.call(
      source.connection,
      ['updates', 'install'],
      args as unknown as Json,
      { me: meOf(run), task: task.id, signal: task.signal, step: told(run, task) },
      { timeoutMs: 4 * HOUR },
    );
    core.plugins.refresh(source.connection);
    runs.step(run, 'install', 'done');
    run.state = 'starting';
    begin(run, task, 'start');
    await live(run, task.signal);
    runs.step(run, 'start', 'done');
  };

  const undo = async (run: Run, task: Task, why: string | undefined, cause: 'rule' | 'user') => {
    run.state = 'undoing';
    run.undone = cause;
    if (why) run.problem = why;
    run.steps = run.steps.map((step) => ({ id: step.id, icon: step.icon, name: step.name, state: 'waiting' }));
    runs.save(run);
    const [member] = run.members as [Member];
    if (member.reported) {
      const item = core.items.one(updateKind, member.reported);
      const source = item && core.plugins.able('update', item.id, 'updates');
      if (!item || !source) throw new Failed('The rollback is not offered');
      begin(run, task, 'install');
      await core.plugins.call(
        source.connection,
        ['updates', 'undo'],
        { update: item } as unknown as Json,
        { me: meOf(run), task: task.id, signal: task.signal },
        { timeoutMs: 4 * HOUR },
      );
    } else {
      if (!run.change) throw new Failed('The change of this update is unknown');
      const record = await core.changes.undo(run.change, {
        me: meOf(run),
        task: task.id,
        signal: task.signal,
        stage: (stage, state) => {
          const id = stage === 'sync' && !run.steps.some((step) => step.id === 'sync') ? 'install' : stage;
          if (state === 'busy') begin(run, task, id);
          else runs.step(run, id, 'done');
        },
      });
      run.undoChange = record.id;
      if (record.state === 'open') throw new Failed('The rollback waits for a merge');
    }
    await clock.wait(Math.min(settle, verifyFor), task.signal);
    const still = run.before && troubleOf(core, { ...run.before, restarts: Number.POSITIVE_INFINITY }, member.machines);
    runs.step(run, 'verify', still ? 'failed' : 'done', still?.text);
    end(run, 'rolledBack', still ? `${run.problem ?? 'Rolled back'}. ${still.text} after the rollback` : run.problem);
  };

  const work = async (run: Run, task: Task) => {
    try {
      const since = resumed.get(run.id);
      if (since !== undefined) {
        resumed.delete(run.id);
        await untilKnown(run, task, since);
      }
      if (run.state === 'undoing') return await undo(run, task, run.problem, run.undone ?? 'rule');
      if (run.state !== 'verifying') {
        run.before ??= await measure(core, appsOn(core, run.members[0]!), clock.now());
        runs.save(run);
        if (run.members[0]!.reported) {
          if (run.state === 'queued' || !isLive(core, run)) await byPlugin(run, task);
        } else {
          const fresh = run.state === 'queued' || run.state === 'copying';
          const known = fresh ? undefined : recordFor(run);
          if (known) take(run, known);
          let record = known;
          if (!(known && known.state !== 'failed') && !(!fresh && isLive(core, run))) {
            if (run.attempts >= attempts) throw new Failed(known?.fault ?? 'The update was interrupted');
            if (moving(run)) await copy(run, task);
            record = await write(run, task);
          }
          if (record && !closed(record)) {
            if (record.state === 'open') {
              run.state = 'open';
              runs.save(run);
              task.step('Waiting for the merge…');
            }
            record = await followed(record.id, task.signal);
            take(run, record);
          }
          if (record?.state === 'closed')
            return end(run, 'failed', `The ${record.pull?.name ?? 'pull request'} was closed`);
          if (record?.state === 'failed' && !isLive(core, run)) throw new Failed(record.fault ?? 'The change failed');
          run.state = 'starting';
          begin(run, task, 'start');
          for (const { app, chart } of run.members)
            if (chart)
              for (const { connection } of core.items.one(appKind, app!)?.from ?? []) core.plugins.refresh(connection);
          await live(run, task.signal, record?.state === 'done');
          await settleMove(run, task);
          runs.step(run, 'start', 'done');
        }
      }
      await verify(run, task);
      end(run, 'installed');
    } catch (fault) {
      if (stopped || turning.has(run.id)) return;
      const times = (breaks.get(run.id) ?? 0) + 1;
      const reported = Boolean(run.members[0]!.reported);
      if (isBreak(fault, reported) && !task.signal.aborted && times <= mostBreaks) {
        breaks.set(run.id, times);
        if (!reported) resumed.set(run.id, Date.now());
        core.tasks.print(task.id, `Interrupted: ${messageOf(fault)}. Trying again`, 'warn');
        log.info('An update goes on after an interruption', { update: titleOf(run), why: messageOf(fault) });
        await clock.wait(Math.min(lookEvery, 5 * SECOND) * times ** 2, task.signal).catch(() => undefined);
        return work(run, task);
      }
      const why = fault instanceof Halt && fault.detail ? `${fault.message}: ${fault.detail}` : messageOf(fault);
      if (!task.signal.aborted) core.tasks.print(task.id, why, 'error');
      const moved = moving(run)?.move;
      const opens = async () => {
        if (moved && isBack(core, run))
          await mover.release(moved, { me: meOf(run), task: task.id }).catch(() => undefined);
      };
      if (!isOwnFault(fault, reported)) run.blameless = true;
      const busy = run.steps.find(({ state }) => state === 'busy');
      if (busy) runs.step(run, busy.id, 'failed', why);
      if (task.signal.aborted) {
        if (run.state === 'verifying') return end(run, 'installed', 'Verification was stopped');
        end(run, 'failed', 'Stopped');
        throw fault;
      }
      log.warn('An update failed', { update: titleOf(run), why });
      const oneway = run.members.some((member) => member.oneway);
      const record = run.change ? undefined : recordFor(run);
      if (record) take(run, record);
      const started = Boolean(run.change) && run.state !== 'undoing';
      if (started && !oneway && !(fault instanceof Unknown) && failure() === 'undo') {
        try {
          await opens();
          return await undo(run, task, why, 'rule');
        } catch (second) {
          if (isBack(core, run)) {
            run.steps = run.steps.map((step) => ({ ...step, state: 'done', at: step.at ?? clock.now() }));
            return end(run, 'rolledBack', why);
          }
          end(run, 'failed', `${why}. The rollback failed: ${messageOf(second)}`);
          throw second;
        }
      }
      await opens();
      end(run, 'failed', why);
      throw fault;
    }
  };

  const start = (run: Run) => {
    const [first] = run.members as [Member];
    const stop = new AbortController();
    working.set(run.id, stop);
    const task = core.tasks.start({
      what: run.state === 'undoing' ? `Roll back ${first.target.name} to ${first.installed}` : titleOf(run),
      kind: 'update',
      by: meOf(run),
      on: {
        kind: first.target.kind === 'site' ? 'app' : first.target.kind,
        id: first.target.id,
        name: first.target.name,
      },
      timeoutMs: 12 * HOUR,
      log: {
        id: run.id,
        about: run.members.map(({ target: { kind, id, name } }) => ({
          kind: kind === 'site' ? 'app' : kind,
          id,
          name,
        })),
      },
      run: async ({ id, signal, step }) => {
        run.task = id;
        const either = AbortSignal.any([signal, stop.signal]);
        try {
          await work(run, { id, signal: either, step });
          return { state: run.state };
        } finally {
          working.delete(run.id);
          breaks.delete(run.id);
          pump();
        }
      },
    });
    run.task = task.id;
    runs.save(run);
  };

  const isSettled = (run: Run) =>
    run.state === 'open' ||
    (run.state === 'verifying' && run.liveAt !== undefined && clock.now() - run.liveAt >= settle);
  const blocks = (active: Run, next: Run) => {
    if (active.members.some((a) => next.members.some((b) => a.tracked === b.tracked))) return true;
    if (isSettled(active)) return false;
    const [a, b] = [active.members[0]!, next.members[0]!];
    if (a.app && a.app === b.app) return true;
    if (a.reported && b.reported) return true;
    const site =
      next.members.some(({ target }) => target.kind === 'site') ||
      active.members.some(({ target }) => target.kind === 'site');
    return site || Boolean(a.reported) !== Boolean(b.reported);
  };
  const pump = () => {
    if (stopped) return;
    const open = runs.open();
    const active = open.filter((run) => working.has(run.id));
    const queue = open
      .filter((run) => run.state === 'queued' && !working.has(run.id))
      .sort((a, b) => a.members[0]!.layer - b.members[0]!.layer);
    const limit = parallel() || Number.POSITIVE_INFINITY;
    for (const run of queue) {
      const unsettled = active.filter((one) => !isSettled(one));
      if (unsettled.length >= limit) break;
      const before = queue.slice(0, queue.indexOf(run)).filter((one) => !working.has(one.id));
      if (active.some((one) => blocks(one, run)) || before.some((one) => blocks(one, run))) continue;
      start(run);
      active.push(run);
    }
  };

  return {
    runs,
    pump,
    install(orders: readonly Order[], me: Me, automatic: boolean) {
      const [first] = orders;
      if (!first || orders.some(({ pending }) => runs.of(pending))) return undefined;
      const members = orders.map(memberOf);
      const gitops = members.some(({ app }) => app && core.items.one(appKind, app)?.gitops);
      const git =
        gitops ||
        (core.settings.get().save !== 'direct' && members.some(({ app }) => app && core.items.one(appKind, app)?.repo));
      const run: Run = {
        id: randomUUID(),
        members,
        by: { id: me.id, name: me.name, kind: me.kind },
        automatic,
        state: 'queued',
        steps: stepsOf(
          members.some(({ move }) => move) ? 'move' : first.pending.reported ? 'plugin' : git ? 'git' : 'direct',
        ),
        files: [],
        startedAt: clock.now(),
        attempts: 0,
        effect: {},
        down: null,
      };
      runs.save(run);
      pump();
      return run;
    },
    undo(id: string, me: Me) {
      const known = runs.open().find((run) => run.id === id) ?? store.runs.get<Run>(id)?.run;
      if (!known) throw new Problem(404, 'missing', 'This update is not in the history');
      if (known.state === 'rolledBack' || known.state === 'undoing')
        throw new Problem(409, 'undone', 'This update is already rolled back');
      if (known.members.some((member) => member.oneway))
        throw new Problem(409, 'oneway', 'This update has no rollback');
      if (!known.change && !known.members[0]!.reported) throw new Problem(409, 'oneway', 'This update changed nothing');
      if (isOpen(known.state) && known.state !== 'verifying')
        throw new Problem(409, 'busy', 'This update is still installing');
      const again = () => {
        const { endedAt: _, ...rest } = known;
        const run: Run = { ...rest, state: 'undoing', undone: 'user', by: { id: me.id, name: me.name, kind: me.kind } };
        runs.save(run);
        start(run);
        return run;
      };
      const busy = working.get(id);
      if (!busy) return again();
      turning.add(id);
      busy.abort(new Error('Rolled back'));
      const waiting = known.task ? core.tasks.wait(known.task) : Promise.resolve();
      void waiting
        .catch(() => undefined)
        .then(() => {
          turning.delete(id);
          again();
        });
      return known;
    },
    resume() {
      for (const run of runs.open()) {
        if (run.state === 'queued') continue;
        resumed.set(run.id, bornAt);
        start(run);
      }
      pump();
    },
    stop() {
      stopped = true;
      for (const one of working.values()) one.abort(new Error('The site stops'));
    },
  };
};
export type Engine = ReturnType<typeof createEngine>;
