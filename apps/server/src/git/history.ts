import type { AppChange } from '@labstead/protocol';
import type { app, event, GitCommit, SetupAnswer } from '@labstead/sdk';
import type { ChangeOrder, ChangeRun, Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { type App, askSetup, fileInGit, targetOf } from './draft.ts';
import type { Engine } from './engine.ts';
import { linesOf, merge3, readDiff } from './lines.ts';
import { partAt } from './places.ts';
import type { Kept } from './records.ts';
import type { GitRepos, Place } from './repos.ts';
import type { Running, SeenImage } from './running.ts';
import { imageParts, type Summary, summarize, versionOf } from './summary.ts';

interface Spot {
  address: string;
  branch?: string;
  paths: string[];
}
type Row = AppChange & { type: Summary['type'] };

const DAY = 86_400_000;
const MOST_COMMITS = 60;
const AT_ONCE = 4;
const NEAR_MS = 30 * 60_000;
const LIST_MS = 60_000;

const inTurn = async <T, R>(list: T[], work: (one: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  const walk = async () => {
    while (next < list.length) {
      const at = next++;
      results[at] = await work(list[at]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, walk));
  return results;
};

const refreshed = ({ edits, back }: Kept): Summary => {
  const image = edits[0]?.change.image ?? '';
  const digest = imageParts(back[0]?.change.image ?? '').digest;
  const from = digest?.replace(/^sha256:/, '').slice(0, 7);
  return {
    type: 'update',
    icon: 'update',
    what: imageParts(image).name,
    ...(from ? { from } : {}),
    to: versionOf(image),
  };
};

export const summaryOf = (record: Kept, name: string): Summary => {
  if (!record.files.length && record.edits.length) return refreshed(record);
  const files = record.files.map(({ path, before, after }) => ({
    path,
    created: !before,
    removed: !after,
    lines: linesOf(before, after),
  }));
  const found = summarize(files, name, record.title);
  return record.type === 'undo' ? { ...found, icon: 'undo' } : found;
};

export const createHistory = (core: Core, repos: GitRepos, engine: Engine, running: Running) => {
  const log = core.log('changes');
  const lists = new Map<string, { until: number; list: Promise<GitCommit[]> }>();

  const spotOf = async (found: App): Promise<Spot | undefined> => {
    const ops = found.gitops ? core.items.one('gitops', found.gitops) : undefined;
    const { repo, path, branch } = (ops ?? {}) as { repo?: string; path?: string; branch?: string };
    const { file } = await (async () => {
      const { source, item } = targetOf(core, { id: found.id });
      return askSetup<SetupAnswer>(core, source, 'read', { item }, { me: core.access.system('git') });
    })().catch((): Pick<SetupAnswer, 'file'> => ({}));
    const inGit = fileInGit(file);
    if (inGit) {
      const shared =
        core.items.all<typeof app>('app').filter((one) => found.gitops && one.gitops === found.gitops).length > 1;
      const folder = path?.replace(/^\.?\/|\/$/g, '');
      if (!shared && folder && inGit.path.startsWith(`${folder}/`))
        return { address: inGit.repo!, branch, paths: [folder] };
      return { address: inGit.repo!, branch, paths: [inGit.path] };
    }
    if (repo && path) return { address: repo, branch, paths: [path.replace(/^\.?\/|\/$/g, '')] };
    const local = file?.path ?? found.file;
    const checkout = await engine.checkouts
      .of(found.machines?.[0], local, { me: core.access.system('git') })
      .catch(() => null);
    if (checkout?.remote && local)
      return {
        address: checkout.remote,
        branch: checkout.branch,
        paths: [local.slice(checkout.folder.length + 1)],
      };
    return undefined;
  };

  const commitsOf = (place: Place, { branch, paths }: Spot, since: number) => {
    const key = [place.connection, place.repo, branch, ...paths, Math.floor(since / DAY)].join('\0');
    const known = lists.get(key);
    if (known && known.until > Date.now()) return known.list;
    const list = Promise.all(
      paths.map((path) => repos.commits(place, { ref: branch ?? place.branch, path, since, limit: MOST_COMMITS })),
    ).then((all) => [...new Map(all.flat().map((commit) => [commit.id, commit])).values()]);
    lists.set(key, { until: Date.now() + LIST_MS, list });
    list.catch(() => lists.delete(key));
    return list;
  };
  const isInside = (path: string, paths: string[]) =>
    paths.some((one) => path === one || path.startsWith(`${one}/`) || one === '');

  const describe = async (place: Place, commit: GitCommit, spot: Spot, name: string): Promise<Summary | null> => {
    const where = spot.paths.join('\n');
    const row = core.db.get<{ data: string }>(
      'SELECT data FROM git_commits WHERE repo = ? AND hash = ? AND place = ?',
      place.link,
      commit.id,
      where,
    );
    if (row) return JSON.parse(row.data) as Summary | null;
    const files = readDiff(await repos.diff(place, commit.id)).filter(({ path }) => isInside(path, spot.paths));
    const summary = files.length ? summarize(files, name, commit.title) : null;
    core.db.run(
      'INSERT OR REPLACE INTO git_commits (repo, hash, place, time, data) VALUES (?, ?, ?, ?, ?)',
      place.link,
      commit.id,
      where,
      commit.time,
      JSON.stringify(summary),
    );
    return summary;
  };

  const fromGit = async (found: App, since: number, records: Kept[]): Promise<Row[]> => {
    const spot = await spotOf(found);
    const place = spot && (await repos.find(spot.address));
    if (!spot || !place) return [];
    const own = new Set(records.flatMap(({ commit }) => commit ?? []));
    const merges = new Set(records.flatMap(({ branch, way }) => (way === 'pull' && branch ? [branch] : [])));
    const pulls = records.flatMap(({ pull }) => (pull ? [`#${pull.id}`] : []));
    const ours = ({ id, title }: GitCommit) =>
      own.has(id) ||
      [...merges].some((branch) => title.includes(branch)) ||
      (/^merge/i.test(title) && pulls.some((mark) => title.includes(mark))) ||
      records.some((record) => title === record.title || title === `${record.title} (#${record.pull?.id})`);
    const commits = (await commitsOf(place, spot, since)).filter((commit) => !ours(commit));
    const rows = await inTurn(commits, async (commit): Promise<Row | null> => {
      const summary = await describe(place, commit, spot, found.name);
      if (!summary) return null;
      return {
        id: `git-${commit.id}`,
        time: commit.time,
        who: commit.author ?? '',
        ...summary,
        undo: summary.type !== 'install' && summary.type !== 'remove' && Boolean(commit.parent) && place.writes,
        link: commit.link,
      };
    });
    return rows.filter((row) => row !== null);
  };

  const fromRecord = (record: Kept, name: string): Row => ({
    id: record.id,
    time: record.ended ?? record.started,
    who: record.by.name,
    ...summaryOf(record, name),
    undo: !record.undone && (record.back.length > 0 || Boolean(record.order.files)),
    broke: record.state === 'failed' || undefined,
    link: record.link,
  });
  const fromImage = (seen: SeenImage): Row => {
    const [before, after] = [imageParts(seen.before), imageParts(seen.after)];
    const same = before.tag === after.tag;
    const short = (digest: string | undefined) => digest?.replace(/^sha256:/, '').slice(0, 7);
    return {
      id: seen.id,
      time: seen.time,
      who: core.plugins.loaded(seen.plugin)?.entry.name ?? seen.plugin,
      type: 'update',
      icon: 'update',
      what: after.name,
      from: same ? short(before.digest) : versionOf(seen.before),
      to: same ? short(after.digest) : versionOf(seen.after),
      undo: !same && core.plugins.able('app', seen.app, 'setup') !== undefined,
    };
  };

  const markBroken = (found: App, rows: Row[]) => {
    const crashes = core.items
      .all<typeof event>('event')
      .filter((one) => one.app === found.id && ['crash', 'outage'].includes(one.type))
      .map((one) => one.at);
    rows.forEach((row, index) => {
      const next = rows[index - 1]?.time ?? Number.POSITIVE_INFINITY;
      const down =
        index === 0 &&
        found.state === 'down' &&
        (found.since ?? 0) >= row.time &&
        (found.since ?? 0) < row.time + NEAR_MS;
      if (down || crashes.some((time) => time >= row.time && time < Math.min(next, row.time + NEAR_MS)))
        row.broke = true;
    });
  };

  const appOf = (id: string) => {
    const found = core.items.one<typeof app>('app', id);
    if (!found) throw new Problem(404, 'missing', 'This app no longer exists');
    return found;
  };
  const read = async (id: string, days: number): Promise<AppChange[]> => {
    const found = appOf(id);
    const since = Date.now() - days * DAY;
    const records = engine.records
      .list({ app: id, since })
      .filter(({ state, commit }) => state === 'done' || (state === 'failed' && commit));
    const own = records.map((record) => fromRecord(record, found.name));
    const git = await fromGit(found, since, records).catch((error: unknown) => {
      log.warn('The commits of an app could not be read', { app: id, reason: messageOf(error) });
      return [];
    });
    const written = [...own, ...git];
    const images = running.list(id, since).map(fromImage);
    const isSame = (one: Row, row: Row) =>
      one.what === row.what &&
      one.type !== 'install' &&
      (one.to === row.to
        ? Math.abs(one.time - row.time) < DAY
        : refreshes.has(one.id) && Math.abs(one.time - row.time) < NEAR_MS);
    const refreshes = new Set(records.filter(({ files }) => !files.length).map((record) => record.id));
    const seen = images.filter((row) => {
      const known = written.find((one) => isSame(one, row));
      if (known && refreshes.has(known.id)) Object.assign(known, { from: row.from, to: row.to });
      return !known;
    });
    const rows = [...written, ...seen].sort((a, b) => b.time - a.time);
    markBroken(found, rows);
    return rows.map(({ type: _type, ...row }) => row);
  };

  const undoCommit = async (found: App, commit: string, run: ChangeRun) => {
    const spot = await spotOf(found);
    const place = spot && (await repos.find(spot.address));
    if (!spot || !place)
      throw new Problem(409, 'repo', `No connected git plugin can open the repository of ${found.name}`);
    const all = await commitsOf(place, spot, Date.now() - 365 * DAY);
    const known = all.find(({ id }) => id === commit);
    if (!known?.parent) throw new Problem(409, 'oneway', 'This change has no rollback');
    const changed = readDiff(await repos.diff(place, commit)).filter(({ path }) => isInside(path, spot.paths));
    const branch = spot.branch ?? place.branch;
    const files = await Promise.all(
      changed.map(async ({ path, created, removed }) => {
        const [before, after, now] = await Promise.all([
          created ? '' : repos.read(spot.address, path, known.parent),
          removed ? '' : repos.read(spot.address, path, commit),
          repos.read(spot.address, path, branch).catch(() => ''),
        ]);
        const back = merge3(after, now, before);
        if (back === null) throw new Problem(409, 'changed', `The same lines of ${path} were changed again later`);
        return { path, before: now, after: back, repo: spot.address, branch };
      }),
    );
    const order: ChangeOrder = {
      title: `Roll back: ${known.title}`,
      type: 'undo',
      files: files.filter((file) => file.before !== file.after),
    };
    if (!order.files!.length) throw new Problem(409, 'same', 'This change is already rolled back');
    return engine.run(order, run);
  };
  const undoImage = (found: App, seen: SeenImage, run: ChangeRun) => {
    const image = seen.before.replace(/@$/, '');
    const now = partAt(core, { app: found.id, repo: imageParts(image).repo });
    const isPart = now && core.plugins.able('part', now.id, 'setup');
    const edit = isPart
      ? { kind: 'part' as const, id: now.id, change: { image } }
      : { id: found.id, change: { image } };
    return engine.run({ title: `Roll back ${found.name} to ${versionOf(image)}`, type: 'undo', edits: [edit] }, run);
  };

  return {
    read,
    async undo(id: string, change: string, run: ChangeRun) {
      const found = appOf(id);
      if (change.startsWith('git-')) return undoCommit(found, change.slice(4), run);
      const seen = running.get(change);
      if (seen && seen.app === id) return undoImage(found, seen, run);
      if (!engine.get(change)?.apps.includes(id)) throw new Problem(404, 'missing', 'This change no longer exists');
      return engine.undo(change, run);
    },
  };
};
