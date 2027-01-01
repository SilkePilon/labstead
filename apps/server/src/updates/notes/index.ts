import { DAY, HOUR } from '../clock.ts';
import type { Store } from '../store.ts';
import type { NotesFound } from '../types.ts';
import { compareNumbers, parseTag } from '../versions/tag.ts';
import { type Advisory, type Hosts, parseRepo, type Repo, type RepoFacts, repoKey } from './hosts.ts';
import { between, type Release, readRelease } from './match.ts';
import { type Line, parseNotes, shorten } from './parse.ts';
import { readSignals, worst } from './signals.ts';

export interface NotesQuery {
  repos: string[];
  from: string;
  to: string;
  pre?: boolean;
}
export interface NotesAnswer {
  repo: string;
  notes: NotesFound;
  at: number | null;
  preview: boolean;
}

const numbersOf = (tag: string) => {
  const parsed = parseTag(tag);
  return parsed.kind === 'version' ? parsed.numbers : undefined;
};
const head = (release: readonly number[], image: readonly number[]) =>
  compareNumbers(release.slice(0, image.length), image);

export const createNotes = (hosts: Hosts, { cache }: Pick<Store, 'cache'>) => {
  const kept = async <T>(key: string, age: number, read: () => Promise<T | undefined>): Promise<T | undefined> => {
    const old = cache.get<T>(key, age);
    if (old !== undefined) return old;
    const fresh = await read();
    if (fresh !== undefined) cache.set(key, fresh);
    return fresh;
  };
  const reached = (found: readonly Release[], from: readonly number[]) =>
    found.some(({ tag }) => {
      const version = readRelease(tag)?.version;
      return version && head(version.numbers, from) <= 0;
    });

  const releases = async (repo: Repo, from: readonly number[], to: readonly number[]) => {
    const key = `releases ${repoKey(repo)}`;
    const known = cache.get<Release[]>(key, 7 * DAY) ?? [];
    const name = repo.path.slice(repo.path.lastIndexOf('/') + 1).toLowerCase();
    if (known.length && reached(known, from) && between(known, from, to, name, true).length) return known;
    const question = `${key} ${to.join('.')}`;
    if (cache.get(question, DAY)) return known;
    const fresh = await hosts.releases(repo, (found) => reached(found, from));
    const slim = fresh.filter(({ tag }) => {
      const version = readRelease(tag)?.version;
      return version && head(version.numbers, from) >= 0;
    });
    cache.set(key, slim);
    cache.set(question, true);
    return slim;
  };

  const patchedBetween = (list: readonly Advisory[], from: readonly number[], to: readonly number[]) =>
    list.filter(({ patched }) =>
      patched.some((version) => {
        const numbers = numbersOf(version);
        return numbers && head(numbers, from) > 0 && head(numbers, to) <= 0;
      }),
    );

  return {
    async read({ repos, from, to, pre = false }: NotesQuery): Promise<NotesAnswer | undefined> {
      const [low, high] = [numbersOf(from), numbersOf(to)];
      if (!low || !high) return undefined;
      for (const link of repos) {
        const repo = parseRepo(link);
        if (!repo) continue;
        const all = await releases(repo, low, high);
        const name = repo.path.slice(repo.path.lastIndexOf('/') + 1).toLowerCase();
        const found = between(all, low, high, name, pre);
        const [newest] = found;
        if (!newest) continue;
        const lines: Line[] = [];
        const bodies: string[] = [];
        for (const release of found.slice(0, 40)) {
          const page = await kept(`page ${repoKey(repo)} ${release.tag}`, 30 * DAY, async () =>
            (await hosts.follow(release).catch(() => undefined))?.slice(0, 60_000),
          );
          const body = page ? `${release.body}\n\n${page}` : release.body;
          lines.push(...parseNotes(body));
          bodies.push(release.body);
        }
        const signals = readSignals(lines, bodies);
        const advisories = await kept(`advisories ${repoKey(repo)}`, DAY, () =>
          hosts.advisories(repo).catch(() => undefined),
        );
        const patched = patchedBetween(advisories ?? [], low, high);
        const ids = new Set([...signals.fixes, ...patched.map(({ id }) => id)].filter(Boolean));
        const severity = worst([signals.severity, ...patched.map((one) => one.severity)]);
        return {
          repo: link,
          at: newest.at,
          preview: newest.preview,
          notes: {
            text: shorten(lines),
            ...(newest.link && { link: newest.link }),
            releases: found.length,
            signals: { ...signals, fixes: ids.size ? [...ids] : signals.fixes, ...(severity && { severity }) },
          },
        };
      }
      return undefined;
    },
    facts(link: string): Promise<RepoFacts | undefined> {
      const repo = parseRepo(link);
      if (!repo) return Promise.resolve(undefined);
      return kept(`repo ${repoKey(repo)}`, 7 * DAY, () => hosts.facts(repo).catch(() => undefined));
    },
    async issues(link: string, at: number, before: number | null, now: number) {
      const repo = parseRepo(link);
      if (!repo) return undefined;
      const count = (from: number, to: number) =>
        kept(`issues ${repoKey(repo)} ${from}`, 12 * HOUR, () => hosts.issues(repo, from, to).catch(() => undefined));
      const open = await count(at, now);
      if (open === undefined) return undefined;
      const last = before === null ? undefined : await count(before, before + (now - at));
      return { open, ...(last !== undefined && { last }) };
    },
  };
};
export type Notes = ReturnType<typeof createNotes>;
