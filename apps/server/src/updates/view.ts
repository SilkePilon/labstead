import type { Past, TaskLog, Tracked, UpdatePolicy, UpdateStep, Waiting } from '@labstead/protocol';
import {
  app as appKind,
  type Kind,
  machine as machineKind,
  part as partKind,
  platform as platformKind,
  stream as streamKind,
  update as updateKind,
} from '@labstead/sdk';
import type { Core } from '../core.ts';
import { product } from '../product.ts';
import { type Assessment, assess, type Check, type Earlier, type Pending, type Scene } from './checks/index.ts';
import { median } from './checks/words.ts';
import { HOUR, MINUTE } from './clock.ts';
import type { Member, Run } from './install/run.ts';
import { parseNotes, shorten } from './notes/parse.ts';
import type { Prepared } from './prepare.ts';
import type { Decision } from './rules/decide.ts';
import type { Store, TrackedRow } from './store.ts';
import type { Reported, Wanted } from './types.ts';
import { parseTag } from './versions/tag.ts';

const MOST_LINES = 8;
const linesOf = (notes: string) => {
  const short = shorten(parseNotes(notes), MOST_LINES);
  if (short.length > 0) return short;
  const plain = notes.split('\n').map((line) => line.replace(/^[-*#\s]+/, '').trim());
  return plain.filter(Boolean).slice(0, MOST_LINES);
};

export const OWN = 'updates';
export const MAJOR = '~major';
const isOwn = ({ from }: Pick<Reported, 'from'>) =>
  from.every(({ plugin, connection }) => plugin === product.id && connection === OWN);

export const reportedItems = (core: Core): Reported[] => core.items.all(updateKind).filter((item) => !isOwn(item));
const reportedTarget = (core: Core, item: Reported): Pending['target'] => {
  const find = (kind: Kind, id?: string) => (id ? core.items.one(kind, id) : undefined);
  const machine = find(machineKind, item.machine ?? (item.machines?.length === 1 ? item.machines[0] : undefined));
  const platform = find(platformKind, item.platform);
  const app = find(appKind, item.app);
  const [kind, found] = app
    ? (['app', app] as const)
    : machine && item.type !== 'platform'
      ? (['machine', machine] as const)
      : (['platform', platform] as const);
  const logo = item.logo ?? found?.logo;
  return { kind, id: found?.id ?? item.id, name: item.name, ...(logo && { logo }) };
};
const sizeOf = (item: Reported) => item.size ?? (item.type === 'packages' ? 'packages' : undefined);

export const pendingsOf = (
  core: Core,
  wanted: ReadonlyMap<string, Wanted>,
  rows: ReadonlyMap<string, TrackedRow>,
): Pending[] => {
  const list: Pending[] = [];
  const own = new Set<string>();
  for (const one of wanted.values()) {
    const found = rows.get(one.id)?.found;
    if (found?.print !== one.print || found.held) continue;
    for (const offer of found.offers) {
      if (one.app) own.add(`${one.app} ${offer.available}`);
      list.push({
        id: offer.lane === 'major' && found.offers.length > 1 ? one.id + MAJOR : one.id,
        tracked: one.id,
        target: one.target,
        type: one.type,
        size: offer.size,
        lane: offer.lane,
        installed: offer.installed,
        available: offer.available,
        releasedAt: offer.releasedAt,
        seenAt: offer.seenAt,
        notes: offer.notes,
        wanted: one,
        offer,
        found,
      });
    }
  }
  for (const item of reportedItems(core)) {
    if (item.state === 'installed' || item.state === 'rolledBack' || item.installed === item.available) continue;
    if (item.app && own.has(`${item.app} ${item.available.replace(/^v(?=\d)/, '')}`)) continue;
    const size = sizeOf(item);
    const id = item.app || wanted.has(item.id) ? `${item.id}.update` : item.id;
    list.push({
      id,
      tracked: id,
      target: reportedTarget(core, item),
      type: item.type,
      ...(size && { size }),
      lane: size === 'major' ? 'major' : 'small',
      installed: item.installed,
      available: item.available,
      releasedAt: item.releasedAt ?? null,
      seenAt: item.seen,
      notes: null,
      reported: item,
    });
  }
  return list;
};

export const sceneOf = (
  core: Core,
  pending: Pending,
  { now, prepared, siblings, earlier }: { now: number; prepared?: Prepared; siblings: Pending[]; earlier: Earlier[] },
): Scene => {
  const { wanted, reported } = pending;
  const appId = wanted?.app ?? reported?.app;
  const app = appId ? core.items.one(appKind, appId) : undefined;
  const all = core.items.all(machineKind);
  const ids = new Set(
    wanted
      ? [
          ...core.items
            .all(partKind)
            .filter((part) => part.app === appId)
            .map(({ machine }) => machine),
          ...(app?.machines ?? []),
        ]
      : [...(reported?.machines ?? []), reported?.machine],
  );
  const machines = all.filter(({ id }) => ids.has(id));
  const platformId = app?.platform ?? reported?.platform ?? machines[0]?.platform;
  const platform = platformId ? core.items.one(platformKind, platformId) : undefined;
  const plugin =
    wanted &&
    reportedItems(core).find(
      (item) => item.app === appId && item.available.replace(/^v(?=\d)/, '') === pending.available,
    );
  return {
    now,
    ...(app && { app }),
    parts: core.items.all(partKind).filter((part) => part.app === appId),
    machines,
    others: platform
      ? all.filter(
          (one) =>
            one.platform === platform.id && !ids.has(one.id) && one.state === 'online' && one.takesApps !== false,
        )
      : [],
    ...(platform && { platform }),
    streams: appId ? core.items.all(streamKind).filter((one) => one.app === appId && !one.paused).length : 0,
    ...(prepared?.setup && { setup: prepared.setup }),
    files: prepared?.files ?? [],
    earlier,
    ...(prepared?.issues && { issues: prepared.issues }),
    siblings,
    ...(plugin && { plugin }),
    ...(prepared?.refusal && { refusal: prepared.refusal }),
    ...(prepared?.closed && { closed: prepared.closed }),
    ...(prepared?.move && { move: prepared.move }),
  };
};

export const earlierOf = (store: Store, tracked: string): (Earlier & { took?: number })[] =>
  store.runs.of<Run>(tracked, 12).flatMap(({ run }) => {
    const member = run.members.find((one) => one.tracked === tracked);
    if (!member || (run.state !== 'installed' && run.state !== 'failed' && run.state !== 'rolledBack')) return [];
    return [
      {
        available: member.available,
        state: run.state,
        downtime: run.down,
        at: run.endedAt ?? run.startedAt,
        ...(run.problem && { problem: run.problem }),
        ...(run.blameless && { blameless: true }),
        ...(run.took && { took: run.took }),
      },
    ];
  });

const takesOf = (pending: Pending, earlier: readonly { took?: number }[]) => {
  const usual = median(earlier.flatMap(({ took }) => (took ? [took] : [])));
  if (usual) return usual;
  const size =
    pending.offer?.images.reduce((sum, { download }) => sum + (download ?? 0), 0) ?? pending.reported?.download;
  return size ? Math.round(MINUTE + size / 10_000) : null;
};
const affectedBy = (core: Core, { wanted, reported }: Pending) => {
  if (reported) return reported.affects ?? [];
  const app = wanted?.app;
  if (!app) return [];
  return core.items.one(appKind, app) ? [app] : [];
};

export interface Card {
  pending: Pending;
  assessment: Assessment;
  decision: Decision;
  waiting: Waiting;
}
export const cardOf = (
  core: Core,
  pending: Pending,
  scene: Scene,
  decide: (assessment: Assessment) => Decision,
  { checks, prepared, fix }: { checks: readonly Check[]; prepared?: Prepared; fix?: Waiting['fix'] },
): Card => {
  const assessment = assess(pending, scene, checks);
  const decision = decide(assessment);
  const { reported, offer, notes } = pending;
  const last = scene.earlier.flatMap(({ downtime }) => (downtime === null ? [] : [downtime])).slice(0, 5);
  const expected = median(last) ?? reported?.downtime ?? prepared?.down ?? null;
  const sizes = offer?.images.map(({ download }) => download) ?? [];
  const download =
    reported?.download ??
    (sizes.length && sizes.every((one) => one !== null) ? sizes.reduce((sum, one) => sum! + one!, 0) : undefined);
  const said = reported?.notes ? linesOf(reported.notes) : undefined;
  const link = notes?.link ?? reported?.notesLink;
  const waiting: Waiting = {
    id: pending.id,
    tracked: pending.tracked,
    target: pending.target,
    type: pending.type,
    ...(pending.size && { size: pending.size }),
    installed: pending.installed,
    available: pending.available,
    releasedAt: pending.releasedAt,
    state: decision.state,
    grade: assessment.grade,
    needs: assessment.needs,
    verdict: assessment.verdict,
    checks: assessment.checks,
    notes: notes || said?.length || link ? { text: notes?.text ?? said ?? [], ...(link && { link }) } : null,
    ...(reported?.packages?.length && { packages: reported.packages }),
    ...(download && { download }),
    machines: scene.machines.map(({ id }) => id),
    affects: affectedBy(core, pending),
    downtime: { expected, last },
    files: scene.files,
    takes: takesOf(pending, scene.earlier as { took?: number }[]),
    plannedAt: decision.plannedAt,
    ...(decision.planned && { planned: decision.planned }),
    steps: [],
    undo: assessment.undo,
    ...(scene.move?.kind === 'postgres' && assessment.undo && { loses: true }),
    ...(assessment.after && { after: assessment.after }),
    ...(assessment.move && { move: assessment.move }),
    ...(fix && { fix }),
  };
  return { pending, assessment, decision, waiting };
};

const stateOf = (run: Run, now: number): Waiting['state'] | undefined => {
  if (run.state === 'undoing') return 'rollingBack';
  if (run.endedAt === undefined) return 'installing';
  const age = now - run.endedAt;
  if (run.state === 'installed') return age < HOUR ? 'installed' : undefined;
  if (run.state === 'rolledBack') return age < HOUR ? 'rolledBack' : undefined;
  return age < 24 * HOUR ? 'failed' : undefined;
};
const canUndo = (run: Run, member: Member) =>
  !member.oneway && run.state !== 'rolledBack' && run.state !== 'undoing' && Boolean(run.change || member.reported);

export const runningCards = (run: Run, now: number, log: TaskLog | undefined): Waiting[] => {
  const state = stateOf(run, now);
  if (!state) return [];
  return run.members.map((member) => ({
    ...member.card,
    state,
    plannedAt: null,
    planned: undefined,
    files: run.files.length ? run.files : member.card.files,
    steps: run.steps,
    effect: run.effect,
    ...(run.task && { task: run.task }),
    ...(log && { log }),
    ...(run.state === 'installed' && run.endedAt && { installedAt: run.endedAt }),
    ...(run.problem && { problem: run.problem }),
    downtime:
      run.down === null
        ? member.card.downtime
        : { expected: run.down, last: [run.down, ...member.card.downtime.last].slice(0, 5), measured: true },
    undo: canUndo(run, member) && (run.state === 'installed' || run.state === 'failed' || run.state === 'verifying'),
  }));
};

export const pastOf = (run: Run, log: TaskLog | undefined): Past[] => {
  const { state, endedAt } = run;
  if (endedAt === undefined || (state !== 'installed' && state !== 'failed' && state !== 'rolledBack')) return [];
  return run.members.map((member) => ({
    id: run.members.length > 1 ? `${run.id}/${member.id}` : run.id,
    target: member.target,
    type: member.type,
    ...(member.size && { size: member.size }),
    installed: member.installed,
    available: member.available,
    startedAt: run.startedAt,
    endedAt,
    automatic: run.automatic,
    state,
    downtime: run.down,
    steps: run.steps as UpdateStep[],
    files: run.files,
    effect: run.effect,
    ...(run.problem && { problem: run.problem }),
    ...(log && { log }),
    undo: canUndo(run, member),
    ...(member.move?.kind === 'postgres' && { loses: true }),
  }));
};

const noNumbers = 'No version numbers';
export const trackedOf = (
  core: Core,
  one: Wanted,
  row: TrackedRow | undefined,
  policy: UpdatePolicy,
  held: string | undefined,
  offer: string | undefined,
): Tracked => {
  const found = row?.found?.print === one.print ? row.found : undefined;
  const parsed = parseTag(one.tag);
  const plain = parsed.kind !== 'version' || parsed.date;
  const app = one.app ? core.items.one(appKind, one.app) : undefined;
  const file = app?.repoPath ?? app?.file;
  const newest = found?.offers.at(-1)?.available;
  const why =
    held ??
    found?.held ??
    (found?.retired ? `Image ${found.retired.text.toLowerCase()}` : undefined) ??
    (found ? undefined : (row?.fault ?? undefined));
  return {
    id: one.id,
    target: one.target,
    type: one.type,
    installed: found?.installed ?? (one.tag || 'Unknown'),
    available: newest ?? (found && !found.held ? found.installed : core.config.demo ? one.tag || null : null),
    source: one.source,
    tracking: found?.tracking ?? (parsed.kind === 'version' ? 'version' : 'digest'),
    place: file ? { label: 'File', text: file } : null,
    checkedAt: row?.checked ?? null,
    installedAt: row?.changed ?? null,
    locks: plain ? { pin: noNumbers, pre: noNumbers } : {},
    ...(why && { held: why }),
    policy,
    ...(offer && { update: offer }),
  };
};
export const trackedReport = (
  core: Core,
  pending: Pending,
  policy: UpdatePolicy,
  held: string | undefined,
): Tracked => {
  const item = pending.reported!;
  const names = (item.machines ?? (item.machine ? [item.machine] : [])).map(
    (id) => core.items.one(machineKind, id)?.name ?? id,
  );
  const fixed = item.type === 'packages' ? 'Packages stay on the installed release' : 'Chosen by the system';
  return {
    id: pending.tracked,
    target: pending.target,
    type: item.type,
    installed: item.installed,
    available: item.available,
    source: item.source ?? item.name,
    tracking: item.tracking ?? 'channel',
    place: names.length ? { label: 'Scope', text: names.length === 1 ? names[0]! : `${names.length} machines` } : null,
    checkedAt: item.checkedAt ?? item.seen,
    installedAt: null,
    locks: { pin: fixed, pre: fixed },
    ...(held && { held }),
    policy,
    update: pending.id,
  };
};
