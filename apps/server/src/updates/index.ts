import { hostname } from 'node:os';
import type { Me, TaskLog, Tracked, UpdateFile, UpdatePolicy, UpdateRules, Waiting } from '@labstead/protocol';
import {
  app as appKind,
  type Json,
  part as partKind,
  quietestHour,
  route as routeKind,
  update as updateKind,
} from '@labstead/sdk';
import type { Core, Module, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { product } from '../product.ts';
import { createCharts } from './charts/client.ts';
import { createChartFinder } from './charts/find.ts';
import { type Check, firstChecks, type Pending } from './checks/index.ts';
import { type Clock, DAY, HOUR, MINUTE, realClock, SECOND } from './clock.ts';
import { collect } from './collect.ts';
import { demoLines, demoPast } from './demo.ts';
import { isSupport } from './engines.ts';
import { createEngine } from './install/engine.ts';
import { isOpen, type Run } from './install/run.ts';
import { createLogins } from './logins.ts';
import { createMover } from './move/index.ts';
import { createHosts } from './notes/hosts.ts';
import { createNotes } from './notes/index.ts';
import { createOthers } from './others/index.ts';
import type { UpdaterKind } from './others/list.ts';
import { createPrepare, type Prepared } from './prepare.ts';
import { promptOf } from './prompt.ts';
import { Busy, createGate, DOCKER, familyOf, type GateOptions, type GateState } from './registry/gate.ts';
import { createHub } from './registry/hub.ts';
import { createInspect } from './registry/inspect.ts';
import { createOci } from './registry/oci.ts';
import { nameOf, parseRef } from './registry/ref.ts';
import { decide } from './rules/decide.ts';
import { grouped, inOrder } from './rules/order.ts';
import { type Happened, preview } from './rules/preview.ts';
import { minuteOfDay, nextAt } from './rules/time.ts';
import { updatesSection } from './section.ts';
import { createStore, migrations, type TrackedRow } from './store.ts';
import { createTracker } from './track.ts';
import type { App, Part, Wanted } from './types.ts';
import {
  type Card,
  cardOf,
  earlierOf,
  MAJOR,
  OWN,
  pastOf,
  pendingsOf,
  reportedItems,
  runningCards,
  sceneOf,
  trackedOf,
  trackedReport,
} from './view.ts';

const LOG_IN_PROMPT = 40;

export type Mend = (input: {
  prompt: string;
  files: UpdateFile[];
  app?: string;
  who: Who;
  signal: AbortSignal;
  step(text: string): void;
}) => Promise<{ files: UpdateFile[]; note?: string }>;
export interface UpdatesOptions {
  clock?: Clock;
  fetch?: typeof fetch;
  pace?: GateOptions['pace'];
  every?: number;
  verifyFor?: number;
  lookEvery?: number;
  checks?: Check[];
  updaters?: UpdaterKind[];
  mend?: Mend;
  self?: (app: App, parts: Part[]) => boolean;
  random?: () => number;
}
export interface Updates extends Module {
  tick(): Promise<void>;
  add(check: Check): void;
  mender(mend: Mend): void;
  requests(): Record<string, number>;
}

const CHECK_EVERY = 12 * HOUR;
const AT_ONCE = 3;
const AT_ONCE_FIRST = 6;
const STEP = 3 * SECOND;
const HUB_STEP = 20 * SECOND;
const HURRY = 3 * SECOND;
const PREPARED_FOR = 6 * HOUR;
const pullsKept = 50;

const isUs = (app: App, parts: Part[]) => {
  const name = hostname();
  return parts.some(
    (part) =>
      part.from.some(({ id }) => name.length >= 8 && id.includes(name)) ||
      part.name === name ||
      (app.id === product.id && part.image?.includes(`/${product.id}`)),
  );
};

export const createUpdates = (core: Core, options: UpdatesOptions = {}): Updates => {
  const { clock = realClock, every = 15 * SECOND, random = Math.random, self = isUs } = options;
  core.db.migrate(migrations);
  const log = core.log('updates');
  const store = createStore(core.db, clock.now);
  const logins = createLogins(core);
  const gate = createGate({
    clock,
    ...(options.fetch && { fetch: options.fetch }),
    ...(options.pace && { pace: options.pace }),
    keep: { load: () => store.value<GateState>('gate'), save: (state) => store.put('gate', state) },
  });
  const oci = createOci(gate, logins.registry, clock);
  const hub = createHub(gate);
  const notes = createNotes(createHosts(gate, logins.token), store);
  const mayPull = (left: number | undefined) => left === undefined || left > pullsKept;
  const tracker = createTracker({
    oci,
    hub,
    inspect: createInspect(oci, () => mayPull(gate.left('registry-1.docker.io'))),
    charts: createCharts(gate, oci),
    findChart: createChartFinder(gate),
    notes,
    store,
    now: clock.now,
  });
  const mover = createMover(core);
  const prepare = createPrepare(core, notes, mover, clock.now);
  const checks = [...(options.checks ?? firstChecks)];
  let { mend } = options;

  let wanted = new Map<string, Wanted>();
  const rows = new Map<string, TrackedRow>(store.tracked.all().map((row) => [row.id, row]));
  const prepared = new Map<string, Prepared>();
  const gits = new Set(core.plugins.providers('git').map(({ connection }) => connection));
  const fixes = new Map<string, NonNullable<Waiting['fix']> & { files?: UpdateFile[] }>();
  const checking = new Set<string>();
  const shown = new Map<string, string>();
  const asked = new Set<string>();
  let doc = '';
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let watcher: NodeJS.Timeout | undefined;
  let soon: NodeJS.Timeout | undefined;
  let soonAt = 0;
  const offs: (() => void)[] = [];

  const zone = () => core.settings.get().units.timeZone;
  const now = () => clock.now();

  const importance = (one: Wanted) => {
    const routes = core.items.all(routeKind).filter(({ app }) => app === one.app);
    const engine = one.images[0] && isSupport(one.images[0].ref);
    const age = Math.max(
      0,
      ...core.items
        .all(partKind)
        .filter(({ app }) => app === one.app)
        .map(({ startedAt }) => startedAt ?? 0),
    );
    return (
      (routes.some(({ reach }) => reach === 'public') ? 8 : 0) +
      (routes.length ? 4 : 0) +
      (one.main ? 2 : 0) +
      (engine ? 0 : 1) +
      age / 1e14
    );
  };
  const gather = () => {
    wanted = new Map(collect(core.items, self).map((one) => [one.id, one]));
    const fresh: Wanted[] = [];
    for (const one of wanted.values()) {
      const row = rows.get(one.id);
      if (!row) fresh.push(one);
      else if (row.found && row.found.print !== one.print) {
        rows.set(one.id, {
          ...row,
          found: null,
          next: Math.min(row.next, now() + MINUTE),
          changed: now(),
          tries: 0,
          fault: null,
        });
        store.tracked.save(rows.get(one.id)!);
      }
    }
    fresh.sort((a, b) => importance(b) - importance(a));
    const turns = new Map<string, number>();
    for (const one of fresh) {
      const family = familyOf(parseRef(one.source)?.host ?? '');
      const turn = turns.get(family) ?? 0;
      turns.set(family, turn + 1);
      const wait = turn * (family === DOCKER ? HUB_STEP : STEP);
      const row: TrackedRow = {
        id: one.id,
        found: null,
        next: now() + wait,
        checked: null,
        changed: null,
        tries: 0,
        fault: null,
      };
      rows.set(one.id, row);
      store.tracked.save(row);
    }
  };
  const left = () =>
    core.config.offline
      ? 0
      : [...rows.values()].filter(({ id, checked, fault }) => wanted.has(id) && checked === null && fault === null)
          .length;

  const policies = () => store.policies.all();
  const holder = (pending: Pending) => {
    const machine = pending.reported?.machine ?? pending.reported?.machines?.[0];
    return others.covering(pending.type, machine);
  };

  const quietFor = (app?: string) => {
    if (!app) return undefined;
    const key = `quiet ${app}`;
    const known = store.cache.get<{ hour: number | null }>(key, DAY);
    return known?.hour ?? undefined;
  };
  const learnQuiet = async (app: string) => {
    const key = `quiet ${app}`;
    if (store.cache.get(key, DAY)) return;
    const own = core.items.all(routeKind).filter((one) => one.app === app && one.requests !== undefined);
    const points = own.length
      ? (
          await core.series
            .read(
              own.map(({ id }) => ({ kind: 'route', id, field: 'requests' })),
              now() - 14 * DAY,
              now(),
              340,
            )
            .catch(() => [])
        )[0]?.points
      : undefined;
    const found = quietestHour(
      (points ?? []).flatMap(([time, value]): [number, number][] => (value === null ? [] : [[time, value]])),
      (time) => Math.floor(minuteOfDay(time, zone()) / 60),
    );
    store.cache.set(key, { hour: found?.hour ?? null });
  };

  const cards = (): Card[] => {
    const all = pendingsOf(core, wanted, rows);
    const [rules, own, plans, skips] = [store.rules(), policies(), store.plans.all(), store.skips.all()];
    return all.flatMap((pending) => {
      const policy = own[pending.tracked];
      if (policy?.how === 'off' || engine.runs.of(pending)) return [];
      const ready = prepared.get(pending.id);
      const scene = sceneOf(core, pending, {
        now: now(),
        ...(ready && { prepared: ready }),
        siblings: all,
        earlier: earlierOf(store, pending.tracked),
      });
      const plan = plans.get(pending.id);
      const skipped = skips.get(pending.id);
      const hour = quietFor(pending.wanted?.app);
      const fix = fixes.get(pending.id);
      const card = cardOf(
        core,
        pending,
        scene,
        (assessment) =>
          decide(pending, assessment, {
            rules,
            ...(policy && { policy }),
            ...(plan && { plan }),
            ...(skipped && { skipped }),
            held: Boolean(holder(pending)),
            ...(hour !== undefined && { quiet: nextAt(now(), `${String(hour).padStart(2, '0')}:00`, zone()) }),
            zone: zone(),
            now: now(),
          }),
        {
          checks,
          ...(ready && { prepared: ready }),
          ...(fix && { fix: { state: fix.state, step: fix.step, ...(fix.note && { note: fix.note }) } }),
        },
      );
      return [fix?.state === 'ready' && fix.files ? mended(card, fix.files) : card];
    });
  };
  const mended = (card: Card, files: UpdateFile[]): Card => {
    const decision =
      card.decision.state === 'scheduled' && card.decision.anyway
        ? card.decision
        : { state: 'review' as const, plannedAt: null };
    const assessment = { ...card.assessment, grade: 'look' as const, verdict: 'Fix ready for review' };
    const { planned: _, ...rest } = card.waiting;
    const waiting = {
      ...rest,
      files,
      state: decision.state,
      plannedAt: decision.plannedAt,
      ...(decision.state === 'scheduled' && decision.planned && { planned: decision.planned }),
      grade: 'look' as const,
      verdict: assessment.verdict,
    };
    return { ...card, assessment, decision, waiting };
  };

  const waitingList = (): Waiting[] => {
    const list = [
      ...engine.runs.open().flatMap((run) => runningCards(run, now(), core.tasks.log(run.id))),
      ...store.runs.since<Run>(now() - DAY).flatMap(({ run }) => runningCards(run, now(), core.tasks.log(run.id))),
    ];
    const seen = new Set<string>();
    const recent = list.filter(
      (one) => !(one.state === 'failed' && fixes.has(one.id)) && !seen.has(one.id) && seen.add(one.id),
    );
    const manager = others.manager();
    const fresh = (manager === 'unknown' ? [] : cards())
      .filter((card) => manager === 'site' || !holder(card.pending))
      .map(({ waiting }) => waiting)
      .filter(
        (one) =>
          !recent.some(
            (old) =>
              old.id === one.id &&
              (old.available === one.available || old.state === 'installing' || old.state === 'rollingBack'),
          ),
      );
    const replaced = new Set(fresh.map(({ id }) => id));
    return [...recent.filter(({ id }) => !replaced.has(id)), ...fresh];
  };

  const publish = () => {
    if (stopped) return;
    const list = waitingList();
    const changed = list.filter((one) => shown.get(one.id) !== JSON.stringify(one));
    const ids = new Set(list.map(({ id }) => id));
    const gone = [...shown.keys()].filter((id) => !ids.has(id));
    for (const one of changed) shown.set(one.id, JSON.stringify(one));
    for (const id of gone) shown.delete(id);
    if (changed.length || gone.length) {
      core.live.put('waiting', changed, gone);
      offer(list);
    }
    const checked = Math.max(0, ...[...rows.values()].map((row) => row.checked ?? 0)) || null;
    const next = {
      rules: store.rules(),
      policies: policies(),
      manager: others.manager(),
      checked,
      left: left(),
      busy: asked.size > 0,
    };
    const text = JSON.stringify(next);
    if (text !== doc) {
      doc = text;
      core.live.doc('updates', next);
    }
  };
  const offer = (list: readonly Waiting[]) => {
    const reported = new Set(reportedItems(core).map(({ id }) => id));
    const items = list
      .filter(({ id }) => !reported.has(id))
      .map((one) => ({
        id: one.id,
        name: one.target.name,
        ...(one.target.logo && { logo: one.target.logo }),
        ...(one.target.kind !== 'machine' && one.target.kind !== 'platform' && { app: one.target.id }),
        state: one.state,
        type: one.type,
        installed: one.installed,
        available: one.available,
        ...(one.size && { size: one.size }),
        ...(one.releasedAt && { releasedAt: one.releasedAt }),
        ...(one.download && { download: one.download }),
        ...(one.downtime.expected !== null && { downtime: one.downtime.expected }),
        ...(one.plannedAt && { plannedAt: one.plannedAt }),
        ...(one.installedAt && { installedAt: one.installedAt }),
        ...(one.problem && { problem: one.problem }),
        ...(one.notes?.text.length && { notes: one.notes.text.join('\n') }),
        ...(one.notes?.link && { notesLink: one.notes.link }),
        ...(one.files[0] && { file: one.files[0].path }),
        needs: one.needs,
        undo: one.undo,
        affects: one.affects,
        checks: one.checks.map(({ name, value, note, result }) => ({ name, value, ...(note && { note }), result })),
      }));
    core.items.apply({
      plugin: product.id,
      connection: OWN,
      collector: OWN,
      details: false,
      final: true,
      items: { update: items as unknown as Json[] },
    });
  };
  const later = (ms = SECOND) => {
    const at = Date.now() + ms;
    if (stopped || (soon && soonAt <= at)) return;
    clearTimeout(soon);
    soonAt = at;
    soon = setTimeout(() => {
      soon = undefined;
      try {
        publish();
      } catch (fault) {
        log.error('The list of updates could not be made', { fault });
      }
    }, ms);
    soon.unref();
  };

  const others = createOthers(core, store, clock.now, {
    wanted: () => [...wanted.values()],
    setup: (app) => prepare.setupFor(app),
    import(found) {
      store.put('rules', { ...store.rules(), ...found.rules });
      for (const one of wanted.values()) {
        const fits = found.policies.filter(
          ({ match }) =>
            one.images.some(
              ({ ref, source }) => match.test(source) || match.test(ref.path) || match.test(nameOf(ref)),
            ) || match.test(one.id),
        );
        if (fits.length)
          store.policies.set(one.id, {
            ...policies()[one.id],
            ...Object.assign({}, ...fits.map(({ policy }) => policy)),
          });
      }
      store.plans.forget();
    },
    changed: () => later(0),
    ...(options.updaters && { kinds: options.updaters }),
  });
  const engine = createEngine({
    core,
    store,
    clock,
    mover,
    failure: () => store.rules().failure,
    parallel: () => store.rules().parallel,
    changed: () => later(200),
    finished(run) {
      for (const member of run.members) {
        store.plans.drop(member.id);
        prepared.delete(member.id);
        fixes.delete(member.id);
        if (run.state !== 'installed' && !run.blameless) store.skips.set(member.id, member.available);
        const row = rows.get(member.tracked);
        if (row) {
          rows.set(member.tracked, {
            ...row,
            next: Math.min(row.next, now() + 2 * MINUTE),
            ...(run.state === 'installed' && { changed: now() }),
          });
          store.tracked.save(rows.get(member.tracked)!);
        }
      }
      later(0);
    },
    ...(core.config.demo && { verifyFor: 20 * SECOND, lookEvery: 2 * SECOND }),
    ...(options.verifyFor !== undefined && { verifyFor: options.verifyFor }),
    ...(options.lookEvery !== undefined && { lookEvery: options.lookEvery }),
  });

  const check = async (id: string): Promise<void> => {
    const one = wanted.get(id);
    const row = rows.get(id);
    if (!one || !row || checking.has(id)) return;
    checking.add(id);
    try {
      const lock = await prepare.lockOf(one).catch(() => undefined);
      const found = lock
        ? { print: one.print, installed: one.tag, offers: [], tracking: 'version' as const, held: lock }
        : await tracker.check(one, policies()[id] ?? {}, row.found);
      rows.set(id, {
        ...row,
        ...rows.get(id),
        found,
        checked: now(),
        next: now() + Math.round(CHECK_EVERY * (0.85 + random() * 0.3)),
        tries: 0,
        fault: null,
      });
    } catch (fault) {
      const tries = row.tries + 1;
      const busy = fault instanceof Busy;
      const wait = busy
        ? fault.until - now() + Math.round(random() * 30 * MINUTE)
        : Math.min(DAY, 30 * MINUTE * 2 ** Math.min(tries, 6));
      if (!busy) log.warn('A version could not be checked', { update: id, fault: messageOf(fault) });
      rows.set(id, {
        ...row,
        ...rows.get(id),
        next: now() + wait,
        tries: busy ? row.tries : tries,
        fault: busy ? 'The registry accepts no requests at the moment' : messageOf(fault),
      });
    } finally {
      checking.delete(id);
      asked.delete(id);
      if (rows.has(id)) store.tracked.save(rows.get(id)!);
    }
    await ready(id);
    later();
  };
  const ready = async (tracked: string, fresh = false) => {
    const all = pendingsOf(core, wanted, rows).filter((pending) => pending.tracked === tracked && pending.offer);
    for (const pending of all) {
      const old = prepared.get(pending.id);
      if (!fresh && old && now() - old.at < PREPARED_FOR) continue;
      prepared.set(pending.id, await prepare.make(pending, null));
    }
    const app = wanted.get(tracked)?.app;
    if (all.length && app) await learnQuiet(app);
  };

  const checkDue = async () => {
    if (core.config.offline || core.config.demo) return;
    const due = [...rows.values()]
      .filter(
        (row) => wanted.has(row.id) && row.next <= now() && !checking.has(row.id) && policies()[row.id]?.how !== 'off',
      )
      .sort((a, b) => Number(asked.has(b.id)) - Number(asked.has(a.id)) || a.next - b.next);
    const most = left() > 0 ? AT_ONCE_FIRST : AT_ONCE;
    await Promise.all(due.slice(0, Math.max(0, most - checking.size)).map(({ id }) => check(id)));
  };
  const installDue = () => {
    if (others.manager() === 'unknown') return;
    const list = cards();
    for (const { pending, decision } of list)
      if (
        decision.state === 'scheduled' &&
        decision.planned !== 'time' &&
        !store.plans.all().has(pending.id) &&
        decision.plannedAt
      )
        store.plans.set({
          id: pending.id,
          version: pending.available,
          way: 'rule',
          time: decision.plannedAt,
          by: 'rules',
        });
    const due = list.filter(({ pending, decision, assessment }) => {
      if (decision.state !== 'scheduled') return false;
      if (decision.planned === 'idle' && assessment.needs.includes('sessions')) return false;
      if (decision.plannedAt !== null && decision.plannedAt > now()) return false;
      if (!pending.reported && !prepared.has(pending.id)) return false;
      return !holder(pending) || decision.anyway;
    });
    const late = due.filter(
      ({ decision }) => decision.planned === 'rule' && now() - (decision.plannedAt ?? now()) > 2 * HOUR,
    );
    for (const { pending } of late) store.plans.drop(pending.id);
    const ready_ = due.filter((card) => !late.includes(card));
    if (!ready_.length) return;
    const order = inOrder(
      ready_.map(({ pending, assessment }) => ({ pending, secure: assessment.needs.includes('security') })),
    ).map(({ pending }) => pending);
    const byId = new Map(ready_.map((card) => [card.pending.id, card]));
    const plans = store.plans.all();
    for (const group of grouped(order, store.rules().group, placeOf)) {
      const own = group.map(({ id }) => byId.get(id)!);
      const plan = plans.get(group[0]!.id);
      const by = plan && plan.way !== 'rule' ? core.access.me(plan.by) : null;
      engine.install(own.map(toOrder), by ?? core.access.system('updates'), !by);
      for (const { id } of group) store.plans.drop(id);
    }
  };
  const toOrder = ({ pending, assessment, waiting }: Card) => {
    const files = fixes.get(pending.id)?.files;
    return { pending, assessment, card: waiting, ...(files && { files }) };
  };

  const placeOf = ({ id, wanted: one }: Pending) => {
    if (fixes.get(id)?.files || prepared.get(id)?.move) return null;
    const app = one?.app ? core.items.one(appKind, one.app) : undefined;
    return `${app?.platform ?? ''} ${app?.repo ?? ''}`;
  };
  const isSetUp = () => (core.settings as { ready?: () => boolean }).ready?.() ?? true;

  const clean = () => {
    const before = now() - 30 * DAY;
    if ((store.value<number>('cleaned') ?? 0) > now() - DAY) return;
    store.put('cleaned', now());
    store.cache.clean(before);
    store.runs.clean(now() - 400 * DAY);
    for (const id of rows.keys()) {
      const row = rows.get(id)!;
      if (wanted.size && !wanted.has(id) && (row.checked ?? 0) < before) {
        rows.delete(id);
        store.tracked.drop(id);
      }
    }
  };
  const findOthers = async () => {
    await others.look().catch(() => []);
    others.settle();
  };
  let ticking = false;
  let next: NodeJS.Timeout | undefined;
  const tick = async () => {
    if (ticking || stopped) return;
    ticking = true;
    try {
      gather();
      clean();
      await findOthers();
      await checkDue();
      for (const pending of pendingsOf(core, wanted, rows)) {
        const old = prepared.get(pending.id);
        if (pending.offer && (!old || now() - old.at >= PREPARED_FOR)) await ready(pending.tracked);
      }
      await findOthers();
      if (!core.config.demo && isSetUp()) installDue();
      publish();
    } catch (fault) {
      log.error('The round of updates failed', { fault });
    } finally {
      ticking = false;
    }
    if (stopped || core.config.demo || left() === 0) return;
    clearTimeout(next);
    next = setTimeout(() => void tick(), HURRY).unref();
  };

  const resolve = (id: string) => {
    if (shown.has(id)) return id;
    const item = core.items.one(updateKind, id);
    const own = item?.from.find(({ connection }) => connection === OWN)?.id;
    return own ?? id;
  };
  const find = (id: string): Card => {
    const own = resolve(id);
    const list = cards();
    const card = list.find(({ pending }) => pending.id === own) ?? list.find(({ pending }) => pending.tracked === own);
    if (!card) throw new Problem(404, 'missing', 'This update is not offered anymore');
    return card;
  };
  const allow = (who: Who, { pending }: Pick<Card, 'pending'>) => {
    const app = pending.wanted?.app ?? pending.reported?.app;
    core.access.check(who.me, 'updates', app);
    if (pending.reported && !app) core.access.check(who.me, 'machines');
  };
  const sees = (me: Me, { target }: Pick<Waiting, 'target'>) => {
    if (me.apps === null) return true;
    return (target.kind === 'app' || target.kind === 'site') && me.apps.includes(target.id);
  };
  const withSeenLog = <T extends { log?: TaskLog }>(me: Me, one: T): T => {
    if (!one.log || core.tasks.seesLog(me, one.log.id)) return one;
    const { log: _, ...rest } = one;
    return rest as T;
  };
  const failureOf = ({ pending }: Card): string[] => {
    const last = store.runs.of<Run>(pending.tracked, 1)[0]?.run;
    if (!last || last.state === 'installed') return [];
    return core.tasks.lastLines(last.id, LOG_IN_PROMPT).map(({ text }) => text.slice(0, 400));
  };
  const audit = (who: Who, what: string, note?: string) =>
    core.audit.add({ who: who.me, what, result: 'done', ...(note && { note }) });

  const history = (): Happened[] => {
    const list = store.runs.since<Run>(now() - 30 * DAY).map(({ run }) => run);
    const done = list.flatMap((run) =>
      run.members.map((member): Happened => {
        const newer = list.find(
          (other) => other.startedAt > run.startedAt && other.members.some((one) => one.tracked === member.tracked),
        );
        return {
          at: run.startedAt,
          ...(member.size && { size: member.size }),
          grade: member.grade,
          secure: member.secure,
          releasedAt: member.releasedAt,
          failed: run.state !== 'installed',
          ...(newer && { replacedAt: newer.startedAt }),
        };
      }),
    );
    const open = cards().map(
      ({ pending, assessment }): Happened => ({
        at: Math.max(pending.releasedAt ?? pending.seenAt, now() - 30 * DAY + 1),
        ...(pending.size && { size: pending.size }),
        grade: assessment.grade,
        secure: assessment.needs.includes('security'),
        releasedAt: pending.releasedAt,
        failed: false,
      }),
    );
    return [...done, ...open];
  };
  const setRules = (rules: Partial<UpdateRules>) => {
    store.put('rules', { ...store.rules(), ...rules });
    store.plans.forget();
  };
  const setPolicy = (id: string, policy: UpdatePolicy) => {
    const before = policies()[id];
    store.policies.set(id, policy);
    store.plans.forget();
    const row = rows.get(id);
    if (
      row &&
      (before?.pin !== policy.pin || before?.pre !== policy.pre || (before?.how === 'off' && policy.how !== 'off'))
    ) {
      rows.set(id, { ...row, next: now() });
      asked.add(id);
    }
  };

  core.settings.section?.(
    updatesSection({
      rules: store.rules,
      policies,
      save(rules, exceptions, who) {
        setRules(rules);
        for (const id of new Set([...Object.keys(policies()), ...Object.keys(exceptions)]))
          setPolicy(id, exceptions[id] ?? {});
        audit(who, 'Changed the rules for updates');
        later(0);
      },
    }),
  );

  core.api.handle({
    async 'updates.check'({ id }) {
      if (core.config.offline)
        throw new Problem(409, 'offline', 'Checking is switched off. Remove LABSTEAD_OFFLINE to check for updates');
      if (core.config.demo) return;
      gather();
      if (id !== undefined) {
        const tracked = resolve(id).replace(MAJOR, '');
        const row = rows.get(tracked);
        if (!row) {
          const item = core.items.one(updateKind, id);
          for (const { connection } of item?.from ?? []) core.plugins.refresh(connection);
          return;
        }
        if (row.checked && now() - row.checked < MINUTE && !row.fault) return;
        asked.add(tracked);
        publish();
        await check(tracked);
        const fault = rows.get(tracked)?.fault;
        publish();
        if (fault) throw new Problem(503, 'registry', fault);
        return;
      }
      for (const row of rows.values()) {
        if (!wanted.has(row.id) || (row.checked && now() - row.checked < HOUR)) continue;
        rows.set(row.id, { ...row, next: Math.min(row.next, now()) });
        asked.add(row.id);
      }
      for (const item of reportedItems(core)) for (const { connection } of item.from) core.plugins.refresh(connection);
      publish();
      void tick();
    },
    'updates.install'({ ids, when, anyway }, who) {
      if (others.manager() === 'unknown')
        throw new Problem(503, 'checking', 'Other update services are still being checked. Retry in a minute');
      const list = ids.map(find);
      for (const card of list) {
        allow(who, card);
        const { pending, assessment } = card;
        const name = pending.target.name;
        const other = holder(pending);
        if (other)
          throw new Problem(409, 'held', `${other.name} manages this update. Switch to built-in updates first`);
        if (pending.reported?.cannot?.includes('updates'))
          throw new Problem(409, 'cannot', `${name} has to be installed on the machine itself`);
        if (engine.runs.of(pending)) throw new Problem(409, 'busy', `${name} is already being updated`);
        if (assessment.after && !ids.map(resolve).includes(assessment.after))
          throw new Problem(409, 'order', `${name}: ${assessment.verdict}`);
        if (assessment.grade === 'stop' && !anyway) throw new Problem(409, 'blocked', `${name}: ${assessment.verdict}`);
      }
      for (const { pending } of list) store.skips.drop(pending.id);
      if (when === 'now') {
        const order = inOrder(
          list.map(({ pending, assessment }) => ({ pending, secure: assessment.needs.includes('security') })),
        );
        for (const group of grouped(
          order.map(({ pending }) => pending),
          store.rules().group,
          placeOf,
        ))
          engine.install(
            group.map((pending) => toOrder(list.find((card) => card.pending === pending)!)),
            who.me,
            false,
          );
      } else {
        for (const { pending } of list)
          store.plans.set({
            id: pending.id,
            version: pending.available,
            way: typeof when === 'number' ? 'time' : when,
            time: typeof when === 'number' ? Math.max(when, now()) : when === 'window' ? now() : null,
            by: who.me.id,
          });
        audit(
          who,
          `Planned ${list.length === 1 ? `the update of ${list[0]!.pending.target.name}` : `${list.length} updates`}`,
        );
      }
      publish();
    },
    'updates.cancel'({ id }, who) {
      const card = find(id);
      allow(who, card);
      const plan = store.plans.all().get(card.pending.id);
      if (!plan) throw new Problem(409, 'unplanned', 'This update is not scheduled');
      store.plans.drop(card.pending.id);
      if (plan.way === 'rule') setPolicy(card.pending.tracked, { ...policies()[card.pending.tracked], how: 'manual' });
      publish();
    },
    'updates.skip'({ id, skip }, who) {
      const card = find(id);
      allow(who, card);
      const { pending } = card;
      if (skip) {
        store.skips.set(pending.id, pending.available);
        store.plans.drop(pending.id);
      } else store.skips.drop(pending.id);
      audit(who, `${skip ? 'Skipped' : 'Offered again'}: ${pending.target.name} ${pending.available}`);
      publish();
    },
    'updates.undo'({ id }, who) {
      const own = resolve(id);
      const [runId] = own.split('/') as [string];
      const open = engine.runs
        .open()
        .find((run) => run.id === runId || run.members.some((one) => one.id === own || one.tracked === own));
      const run = open ?? store.runs.get<Run>(runId)?.run ?? store.runs.of<Run>(own.replace(MAJOR, ''), 1)[0]?.run;
      if (!run) throw new Problem(404, 'missing', 'This update is not in the history');
      for (const member of run.members) core.access.check(who.me, 'updates', member.app);
      engine.undo(run.id, who.me);
      publish();
    },
    'updates.past'({ before = now() + 1, limit }, { me }) {
      const own = store.runs.ended<Run>(before, limit).flatMap(({ run }) => pastOf(run, core.tasks.log(run.id)));
      const old = core.config.demo ? demoPast(core, before, limit - own.length) : [];
      const all = [...own, ...old.map((one) => ({ ...one, log: core.tasks.fill(one.id, one.target, demoLines(one)) }))];
      return all.filter((one) => sees(me, one)).map((one) => withSeenLog(me, one));
    },
    'updates.tracked'(_, { me }) {
      gather();
      const own = policies();
      const offers = new Map(cards().map(({ pending }) => [pending.tracked, pending.id]));
      const list = [...wanted.values()].map((one) => {
        const other = others.covering(one.type);
        return trackedOf(
          core,
          one,
          rows.get(one.id),
          own[one.id] ?? {},
          other && `Managed by ${other.name}`,
          offers.get(one.id),
        );
      });
      const reported = pendingsOf(core, wanted, rows)
        .filter((pending) => pending.reported)
        .map((pending) => {
          const other = holder(pending);
          return trackedReport(core, pending, own[pending.tracked] ?? {}, other && `Managed by ${other.name}`);
        });
      const twice = (one: Tracked) =>
        reported.some(
          ({ target, type, installed }) =>
            target.id === one.target.id && target.kind === 'app' && type === one.type && installed === one.installed,
        );
      return [...list.filter((one) => !twice(one)), ...reported].filter((one) => sees(me, one));
    },
    'updates.policy'({ id, policy }, who) {
      const one = wanted.get(id) ?? pendingsOf(core, wanted, rows).find(({ tracked }) => tracked === id);
      if (!one) throw new Problem(404, 'missing', 'This version is not tracked');
      core.access.check(who.me, 'updates', 'app' in one ? one.app : undefined);
      setPolicy(id, policy);
      audit(who, `Changed the updates of ${one.target.name}`);
      publish();
      void tick();
    },
    'updates.rules'(rules, who) {
      if (who.me.apps !== null)
        throw new Problem(403, 'access', 'Rules apply to all apps. This account sees only some of them');
      setRules(rules);
      audit(who, 'Changed the rules for updates', Object.keys(rules).join(', '));
      publish();
      void tick();
    },
    'updates.preview': (rules) => preview(history(), rules, now()),
    'updates.others': () => others.list(),
    async 'updates.take'({ from }, who) {
      if (who.me.apps !== null) throw new Problem(403, 'access', 'Only an account that sees all apps can switch');
      return others.take(from, who);
    },
    async 'updates.back'({ to }, who) {
      if (who.me.apps !== null) throw new Problem(403, 'access', 'Only an account that sees all apps can switch');
      return others.back(to, who);
    },
    'updates.prompt'({ id }) {
      const card = find(id);
      const app = card.pending.wanted?.app ? core.items.one(appKind, card.pending.wanted.app) : undefined;
      const platform = app?.platform
        ? (core.items.one('platform', app.platform) as { type?: string } | undefined)?.type
        : undefined;
      return {
        text: promptOf(card, { git: Boolean(app?.gitops), ...(platform && { platform }), log: failureOf(card) }),
      };
    },
    'updates.mend'({ id }, who) {
      const card = find(id);
      allow(who, card);
      if (!mend || !core.settings.get().assistant.on)
        throw new Problem(409, 'assistant', 'The assistant is switched off');
      const { pending, waiting } = card;
      const app = pending.wanted?.app ?? (pending.target.kind === 'app' ? pending.target.id : undefined);
      const step = (text: string) => {
        fixes.set(pending.id, { state: 'busy', step: text });
        publish();
      };
      const { text } = { text: promptOf(card, { git: true, log: failureOf(card) }) };
      const run = mend;
      core.tasks.start({
        what: `Prepare ${pending.target.name} ${pending.available}`,
        kind: 'assistant',
        by: who.me,
        ...(app && { on: { kind: 'app', id: app, name: pending.target.name } }),
        timeoutMs: 15 * MINUTE,
        run: async (task) => {
          try {
            step('Reading release notes…');
            const own = waiting.files.length || !app ? waiting.files : await prepare.filesOf(app);
            const { files, note } = await run({
              prompt: text,
              files: own,
              ...(app && { app }),
              who,
              signal: task.signal,
              step(one) {
                task.step(one);
                step(one);
              },
            });
            store.plans.drop(pending.id);
            fixes.set(pending.id, { state: 'ready', step: 'Fix ready', files, ...(note && { note }) });
            publish();
          } catch (fault) {
            fixes.set(pending.id, { state: 'failed', step: messageOf(fault) });
            publish();
            throw fault;
          }
        },
      });
    },
  });

  return {
    name: 'updates',
    tick,
    add: (one) => void checks.push(one),
    mender(one) {
      mend = one;
    },
    requests: gate.counts,
    async start() {
      core.live.source('waiting', () => waitingList());
      core.live.filter('waiting', ({ me }, entry) => sees(me, entry as Waiting));
      core.live.shape('waiting', ({ me }, entry) => withSeenLog(me, entry));
      offs.push(
        core.bus.on('items', ({ kind, set, gone }) => {
          if (
            kind === 'part' &&
            (gone.length || (set as unknown as Part[]).some(({ image }) => image && others.isUpdater(image)))
          )
            others.forget();
          if (['app', 'part', 'machine', 'update', 'stream', 'platform'].includes(kind)) later(2 * SECOND);
        }),
        core.bus.on('connection', ({ connection: { id, plugin, state }, gone }) => {
          const isOpen = !gone && state === 'connected';
          if (!core.plugins.loaded(plugin)?.plugin.git || gits.has(id) === isOpen) return;
          if (isOpen) gits.add(id);
          else gits.delete(id);
          for (const [key, one] of prepared) if (one.closed || one.refusal || !isOpen) prepared.delete(key);
          later(2 * SECOND);
        }),
        core.bus.on('settings', ({ settings, before }) => {
          if (settings.units.timeZone !== before.units.timeZone) store.plans.forget();
        }),
      );
      gather();
      publish();
      engine.resume();
      timer = setInterval(() => void tick(), every);
      timer.unref();
      watcher = setInterval(() => void findOthers(), every);
      watcher.unref();
      void tick();
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      clearInterval(watcher);
      clearTimeout(next);
      clearTimeout(soon);
      for (const off of offs) off();
      engine.stop();
    },
  };
};
export { isOpen };
