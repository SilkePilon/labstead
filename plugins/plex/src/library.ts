import type { Draft, event, job, stat, update } from '@labstead/sdk';
import { type Any, DAY, HOUR, listOf, many, type Row, secondsOf } from '../../_media/api.ts';
import { inSteps, type Steps } from '../../_media/scan.ts';
import { type FolderType, fillShelves, type Shelf, type Title } from '../../_media/shelf.ts';
import { ask, identityOf, pagesOf, read, sectionsOf } from './api.ts';
import { sessionsOf } from './streams.ts';

const PAGE = 200;
const HISTORY_PAGE = 500;
const REMEMBERED = 3 * 365 * DAY;
const SETTINGS_FOR = HOUR;

interface Content {
  type: FolderType;
  file: number;
  counts: [type: number, id: string, name: string][];
}
const contents: Record<string, Content> = {
  movie: { type: 'movies', file: 1, counts: [[1, 'movies', 'Movies']] },
  show: {
    type: 'series',
    file: 4,
    counts: [
      [2, 'series', 'Series'],
      [4, 'episodes', 'Episodes'],
    ],
  },
  artist: {
    type: 'music',
    file: 10,
    counts: [
      [9, 'albums', 'Albums'],
      [10, 'songs', 'Songs'],
    ],
  },
  photo: { type: 'photos', file: 13, counts: [[13, 'photos', 'Photos']] },
};

const page = (start: number, size: number) => ({ 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': size });

const holderOf = (item: Row): { id: string; name: string } => {
  const idOf = (key: unknown, rating: unknown) =>
    String(
      rating ??
        String(key ?? '')
          .split('/')
          .at(-1),
    );
  if (item.type === 'episode')
    return { id: idOf(item.grandparentKey, item.grandparentRatingKey), name: item.grandparentTitle ?? item.title };
  if (item.type === 'track')
    return {
      id: idOf(item.parentKey, item.parentRatingKey),
      name: [item.parentTitle, item.grandparentTitle].filter(Boolean).join(', ') || item.title,
    };
  return { id: idOf(item.key, item.ratingKey), name: item.title };
};

async function* readPlayed(first: Any): Steps<Map<string, number>> {
  let lab = first;
  const played = new Map<string, number>();
  const since = Math.floor((Date.now() - REMEMBERED) / 1000);
  for (let start = 0; ; start += HISTORY_PAGE) {
    const { Metadata } = await read(lab, '/status/sessions/history/all', {
      sort: 'viewedAt:desc',
      'viewedAt>': since,
      ...page(start, HISTORY_PAGE),
    });
    const rows = listOf<Row>(Metadata);
    for (const row of rows) {
      const { id } = holderOf(row);
      played.set(id, Math.max(played.get(id) ?? 0, secondsOf(row.viewedAt) ?? 0));
    }
    if (rows.length < HISTORY_PAGE) return played;
    lab = yield;
  }
}

const sizeOf = (item: Row) =>
  listOf<Row>(item.Media)
    .flatMap(({ Part }) => listOf<Row>(Part))
    .reduce((sum, { size }) => sum + (Number(size) || 0), 0);

async function* readTitles(first: Any, key: string, type: number): Steps<Map<string, Title>> {
  let lab = first;
  const titles = new Map<string, Title>();
  for (let start = 0; ; start += PAGE) {
    const { Metadata } = await read(lab, `/library/sections/${key}/all`, {
      ...{ type, sort: 'addedAt:asc' },
      ...page(start, PAGE),
    });
    const rows = listOf<Row>(Metadata);
    for (const row of rows) {
      const { id, name } = holderOf(row);
      const title = titles.get(id) ?? { name, size: 0 };
      title.size += sizeOf(row);
      title.addedAt = Math.max(title.addedAt ?? 0, secondsOf(row.addedAt) ?? 0) || undefined;
      title.playedAt = Math.max(title.playedAt ?? 0, secondsOf(row.lastViewedAt) ?? 0) || undefined;
      titles.set(id, title);
    }
    if (rows.length < PAGE) return titles;
    lab = yield;
  }
}

export const library = inSteps(12 * HOUR, async function* (first) {
  let lab = first;
  const shelves: Shelf[] = [];
  const sections = await sectionsOf(lab);
  const { libraries } = await pagesOf(lab);
  const played = yield* readPlayed(lab);
  lab = yield;
  const playing = new Set((await sessionsOf(lab)).map((session) => holderOf(session).id));
  for (const { key, type, title, Location } of sections) {
    const content = contents[type];
    if (!content) continue;
    const titles = yield* readTitles(lab, String(key), content.file);
    lab = yield;
    shelves.push({
      ...{ id: String(key), name: title, type: content.type, link: libraries },
      path: listOf<Row>(Location)[0]?.path,
      titles: [...titles].map(([id, one]) => ({
        ...one,
        playedAt: Math.max(one.playedAt ?? 0, played.get(id) ?? 0) || undefined,
        playing: playing.has(id) || undefined,
      })),
    });
  }
  return fillShelves(lab, 'plex', shelves);
});

export async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const [sections, { libraries }] = await Promise.all([sectionsOf(lab), pagesOf(lab)]);
  const found = new Map<string, Draft<typeof stat>>();
  for (const { key, type } of sections) {
    for (const [sort, id, name] of contents[type]?.counts ?? []) {
      const { totalSize, size } = await read(lab, `/library/sections/${key}/all`, { type: sort, ...page(0, 0) });
      const before = found.get(id) ?? { id, name, value: 0, unit: name.toLowerCase(), order: found.size + 1 };
      found.set(id, { ...before, value: before.value + Number(totalSize ?? size ?? 0), link: libraries });
    }
  }
  return [...found.values()];
}

const groupOf = (item: Row) =>
  item.type === 'episode'
    ? `${item.grandparentRatingKey}-${item.parentIndex}-${Math.floor(item.addedAt / 86_400)}`
    : String(item.ratingKey);
const addedName = (rows: Row[]) => {
  const [item] = rows as [Row, ...Row[]];
  if (item.type === 'season') return `${item.parentTitle}, ${String(item.title).toLowerCase()}`;
  if (item.type === 'album') return [item.title, item.parentTitle].filter(Boolean).join(', ');
  if (item.type !== 'episode') return String(item.title);
  const season = item.parentIndex ? `season ${item.parentIndex}` : 'specials';
  const what = rows.length > 1 ? many(rows.length, 'episode') : `episode ${item.index ?? item.title}`;
  return `${item.grandparentTitle}, ${season}, ${what}`;
};
export async function collectAdded(lab: Any): Promise<Draft<typeof event>[]> {
  const [{ Metadata }, { item }] = await Promise.all([read(lab, '/library/recentlyAdded', page(0, 40)), pagesOf(lab)]);
  const groups = Map.groupBy(
    listOf<Row>(Metadata).filter(({ addedAt }) => Number(addedAt) > 0),
    groupOf,
  );
  return [...groups].map(([id, rows]) => ({
    id: `added-${id}`,
    name: addedName(rows),
    link: item(rows[0]!.grandparentKey ?? rows[0]!.key),
    at: Number(rows[0]!.addedAt) * 1000,
    type: 'other',
    reason: 'Added to the library',
    level: 'info',
  }));
}

let schedule: { at: number; enabled: boolean; every?: number } | undefined;
async function scheduleOf(lab: Any) {
  if (schedule && Date.now() - schedule.at < SETTINGS_FOR) return schedule;
  const settings = listOf<Row>((await read(lab, '/:/prefs')).Setting);
  const settingOf = (name: string) => settings.find(({ id }) => id === name)?.value;
  const enabled = [true, 1, '1', 'true'].includes(settingOf('ScheduledLibraryUpdatesEnabled'));
  schedule = {
    at: Date.now(),
    enabled,
    every: enabled ? secondsOf(settingOf('ScheduledLibraryUpdateInterval')) : undefined,
  };
  return schedule;
}
export async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const [sections, { enabled, every }, { libraries }] = await Promise.all([
    sectionsOf(lab),
    scheduleOf(lab),
    pagesOf(lab),
  ]);
  return sections.map(({ key, title, refreshing, scannedAt }) => {
    const lastAt = secondsOf(scannedAt);
    return {
      id: String(key),
      name: `Scan ${title}`,
      link: libraries,
      state: refreshing ? 'running' : lastAt ? 'succeeded' : 'scheduled',
      ...{ enabled, every, lastAt },
      nextAt: every && lastAt ? Math.max(Date.now(), lastAt + every) : undefined,
      cannot: refreshing ? ['run'] : ['stop'],
    };
  });
}

export async function scan(lab: Any, key: string): Promise<void> {
  await ask(lab, `/library/sections/${encodeURIComponent(key)}/refresh`);
  lab.refresh('jobs');
  for (let round = 0; ; round++) {
    await lab.sleep(round < 10 ? '1s' : '5s');
    const section = (await sectionsOf(lab)).find((one) => String(one.key) === key);
    if (!section) throw new Error('The library is gone');
    if (!section.refreshing) return;
    const running = listOf<Row>((await read(lab, '/activities')).Activity).find(
      ({ Context }) => String(Context?.librarySectionID) === key,
    );
    lab.step('Scanning…', Math.max(0, Number(running?.progress) || 0));
  }
}
export const stopScan = (lab: Any, key: string) => lab.delete(`/library/sections/${encodeURIComponent(key)}/refresh`);

const open = new Set(['available', 'downloading', 'downloaded', 'tonight', 'notify', 'error']);
export async function collectUpdate(lab: Any): Promise<Draft<typeof update>[]> {
  const [{ version }, { Release, checkedAt }, { dashboard }] = await Promise.all([
    identityOf(lab),
    read(lab, '/updater/status'),
    pagesOf(lab),
  ]);
  const plain = (text: string) => String(text).replace(/-.*$/, '');
  return listOf<Row>(Release)
    .filter((release) => open.has(release.state) && plain(release.version) !== plain(version))
    .slice(0, 1)
    .map((release) => ({
      ...{ id: 'server', name: 'Plex', state: 'ready', type: 'app', link: dashboard },
      installed: plain(version),
      available: plain(release.version),
      checkedAt: secondsOf(checkedAt),
      notes: [release.added, release.fixed].filter(Boolean).join('\n') || undefined,
    }));
}
