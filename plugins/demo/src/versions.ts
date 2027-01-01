import type { Draft } from '@labstead/sdk';
import type { update } from '@labstead/sdk/kinds';
import { type Cycle, lastIndex, momentOf, momentsBetween } from './cycles.ts';
import type { AppSpec, UpdateSpec } from './homes/types.ts';
import { seedOf } from './noise.ts';
import { DAY, dayOf, FIRST_DAY, HOUR, SECOND, startOfDay } from './time.ts';
import { MB, type World } from './world.ts';

type Track = Pick<UpdateSpec, 'id' | 'every' | 'released' | 'waits' | 'next' | 'installed'>;
export interface UpdateMark {
  index: number;
  state: 'installing' | 'installed' | 'failed' | 'rolledBack' | 'rollingBack' | 'skipped';
  startedAt: number;
  progress?: number;
  problem?: string;
}

const quietTracks = new Map<string, Track>();
const quietTrack = (id: string): Track => {
  const known = quietTracks.get(id);
  if (known) return known;
  const seed = seedOf(id);
  const made = { id, every: 23 + (seed % 19), released: 2 + ((seed >>> 8) % 17), waits: 1 };
  quietTracks.set(id, made);
  return made;
};
export const specOf = (world: World, app: AppSpec) => world.home.updates.find((one) => one.app === app.id && !one.part);
const trackOf = (world: World, app: AppSpec): Track => specOf(world, app) ?? quietTrack(app.id);
const cycleOf = ({ every, released }: Track): Cycle => ({ every: every * DAY, first: FIRST_DAY - released * DAY });
const installedByItself = (track: Track, time: number) => lastIndex(track.id, cycleOf(track), time - track.waits * DAY);

const markOf = (world: World, id: string) => world.store.get<UpdateMark>(`update:${id}`);
function installedIndex(world: World, track: Track, time: number): number {
  const mark = markOf(world, track.id);
  const own = mark && mark.value.state === 'installed' && mark.at <= time ? mark.value.index : Number.NEGATIVE_INFINITY;
  return Math.max(installedByItself(track, time), own);
}

export function bump(version: string, by: number): string {
  const [, before = '', last = '0', after = ''] = /^(.*\.)(\d+)((?!.*\.\d).*)$/.exec(version) ?? [];
  if (before === '') return version;
  const number = Number(last) + by;
  if (number >= 0) return `${before}${number}${after}`;
  return `${bump(before.slice(0, -1), -1)}.${Math.abs(number) + 1}${after}`;
}
const versionAt = (base: string, next: string | undefined, offset: number) =>
  offset > 0 && next
    ? next.replace(/\{(\d+)\}/, (_all, number: string) => String(Number(number) + offset - 1))
    : bump(base, offset);

function versionOfTrack(world: World, track: Track, base: string, time: number, ahead = 0): string {
  const offset = installedIndex(world, track, time) - installedByItself(track, FIRST_DAY) + ahead;
  return versionAt(base, track.next, offset);
}
export const versionOf = (world: World, app: AppSpec, time = world.time) =>
  versionOfTrack(world, trackOf(world, app), app.version, time);
export const packagesVersion = (world: World, id: string) => {
  const spec = world.home.updates.find((one) => one.id === id);
  return spec?.installed === undefined ? undefined : versionOfTrack(world, spec, spec.installed, world.time);
};

export interface Installed {
  app: AppSpec;
  at: number;
  before: string;
  after: string;
}
const installMoment = (app: AppSpec, at: number) => startOfDay(dayOf(at)) + 3 * HOUR + (seedOf(app.id) % 240) * SECOND;
function installsOf(world: World, app: AppSpec, from: number, to: number): Installed[] {
  const track = trackOf(world, app);
  const shift = track.waits * DAY;
  return momentsBetween(track.id, cycleOf(track), from - shift, to - shift)
    .map(({ at }) => installMoment(app, at + shift))
    .filter((at) => at <= to)
    .map((at) => ({ app, at, before: versionOf(world, app, at - 2 * DAY), after: versionOf(world, app, at + DAY) }))
    .filter(({ before, after }) => before !== after);
}
export const installsBetween = (world: World, from: number, to: number): Installed[] =>
  world.apps.flatMap((app) => installsOf(world, app, from, to));

export function installedAt(world: World, app: AppSpec, time = world.time): number {
  const track = trackOf(world, app);
  const cycle = cycleOf(track);
  const index = installedByItself(track, time);
  const at = installMoment(app, momentOf(track.id, cycle, index) + track.waits * DAY);
  const mark = markOf(world, track.id);
  const own = mark?.value.state === 'installed' && mark.at <= time ? mark.at : 0;
  return Math.max(at <= time ? at : installMoment(app, momentOf(track.id, cycle, index - 1) + track.waits * DAY), own);
}

export const fileOf = (world: World, app: AppSpec) =>
  world.isCluster
    ? `${world.home.folder}/${app.space ?? 'default'}/${app.id}.yaml`
    : `${world.home.folder}/${app.id}/compose.yaml`;
export const imageOf = (image: string) =>
  /^(immich-app|paperless-ngx|home-assistant|mealie-recipes|karakeep-app|goauthentik|koenkk|qmcgaw)\//.test(image)
    ? `ghcr.io/${image}`
    : `docker.io/${image.includes('/') ? image : `library/${image}`}`;

export interface WaitingUpdate {
  spec: UpdateSpec;
  index: number;
  installed: string;
  available: string;
  releasedAt: number;
  mark: UpdateMark | undefined;
}
export function waitingUpdates(world: World): WaitingUpdate[] {
  return world.home.updates.flatMap((spec) => {
    const app = spec.app === undefined ? undefined : world.apps.find(({ id }) => id === spec.app);
    if (spec.app !== undefined && !app) return [];
    const index = lastIndex(spec.id, cycleOf(spec), world.time);
    if (installedIndex(world, spec, world.time) >= index) return [];
    const part = app?.parts?.find(({ id }) => id === spec.part);
    const base = spec.installed ?? part?.version ?? app?.version ?? '1.0.0';
    const mark = markOf(world, spec.id)?.value;
    return [
      {
        spec,
        index,
        installed: versionOfTrack(world, spec, base, world.time),
        available: versionOfTrack(world, spec, base, world.time, 1),
        releasedAt: momentOf(spec.id, cycleOf(spec), index),
        mark: mark?.index === index ? mark : undefined,
      },
    ];
  });
}

const blocked = (world: World, { spec }: WaitingUpdate) =>
  spec.state === 'blocked' && waitingUpdates(world).some((other) => other.spec.id === spec.after);

const KEPT = 2 * DAY;
export const installedUpdates = (world: World): Draft<typeof update>[] =>
  world.home.updates.flatMap((spec) => {
    const mark = markOf(world, spec.id);
    if (mark?.value.state !== 'installed' || world.time - mark.at > KEPT) return [];
    const app = spec.app === undefined ? undefined : world.apps.find(({ id }) => id === spec.app);
    const part = app?.parts?.find(({ id }) => id === spec.part);
    const base = spec.installed ?? part?.version ?? app?.version ?? '1.0.0';
    const version = versionOfTrack(world, spec, base, world.time);
    return [
      {
        id: spec.id,
        name: spec.name ?? app?.name ?? spec.id,
        app: spec.app,
        logo: app?.logo,
        machines: spec.machines,
        state: 'installed',
        type: spec.type ?? 'app',
        installed: version,
        available: version,
        installedAt: mark.at,
        undo: spec.undo ?? true,
      },
    ];
  });

export function updates(world: World): Draft<typeof update>[] {
  const waiting = waitingUpdates(world).map((waiting): Draft<typeof update> => {
    const { spec, installed, available, releasedAt, mark } = waiting;
    const app = spec.app === undefined ? undefined : world.app(spec.app);
    const part = app?.parts?.find(({ id }) => id === spec.part);
    const stuck = blocked(world, waiting);
    const waitsFor = spec.state === 'blocked' && !stuck ? 'review' : (spec.state ?? 'ready');
    const state = mark && mark.state !== 'installed' ? mark.state : waitsFor;
    const tonight = startOfDay(dayOf(world.time + 21 * HOUR)) + 3 * HOUR;
    return {
      id: spec.id,
      name: spec.name ?? app?.name ?? spec.id,
      app: spec.app,
      logo: app?.logo ?? (spec.type === 'platform' ? world.home.platform.logo : undefined),
      machine: spec.machines?.length === 1 ? spec.machines[0] : undefined,
      machines: spec.machines,
      state,
      type: spec.type ?? 'app',
      installed,
      available,
      size: spec.size,
      source: app ? imageOf(part?.image ?? app.image) : undefined,
      tracking: spec.type === 'packages' || spec.type === 'platform' ? 'channel' : 'version',
      releasedAt,
      checkedAt: world.time - (world.time % HOUR),
      part: app && !world.isCluster ? partId(app, spec.part ?? app.parts?.[0]?.id ?? app.id) : undefined,
      platform: world.home.platform.id,
      affects: spec.affects ?? (spec.app === undefined ? [] : [spec.app]),
      needs: stuck ? ['build'] : spec.needs?.filter((need) => need !== 'build'),
      checks: spec.checks?.map(([name, value, note, result]) => ({ name, value, note, result })),
      notes: spec.notes.join('\n'),
      notesLink: `https://releases.example.com/${spec.id}/${available}`,
      packages: spec.packages?.map(([name, before, after, security]) => ({
        name,
        installed: before,
        available: after,
        security,
      })),
      fixes: spec.packages?.filter(([, , , security]) => security).length || undefined,
      severity: spec.severity,
      download: spec.download === undefined ? undefined : spec.download * MB,
      downtime: spec.downtime === undefined ? undefined : spec.downtime * SECOND,
      undo: spec.undo ?? true,
      after: stuck ? spec.after : undefined,
      file: app ? fileOf(world, app) : undefined,
      repo: world.isCluster && app ? repoLink(world) : undefined,
      problem: mark?.problem ?? (stuck ? spec.problem : undefined),
      progress: mark?.progress,
      startedAt: mark?.startedAt,
      plannedAt: state === 'ready' ? tonight : undefined,
      automatic: state === 'ready' ? true : undefined,
    };
  });
  const open = new Set(waiting.map(({ id }) => id));
  return [...waiting, ...installedUpdates(world).filter(({ id }) => !open.has(id))];
}

export const repoLink = (world: World) => `https://git.example.com/${world.home.repo}`;
export const partId = (app: AppSpec, id: string) => `${app.id}/${id}`;
