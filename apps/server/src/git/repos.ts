import {
  type GitAuthor,
  type GitCommit,
  type GitFile,
  type GitPull,
  type GitRepo,
  type GitWrite,
  type GitWritten,
  HostError,
  isSameServer,
  type Json,
  type PullName,
  repoAddress,
} from '@labstead/sdk';
import type { Actor, Core, Repos } from '../core.ts';
import { messageOf } from '../problem.ts';

export type Place = GitRepo & { connection: string; pulls: PullName | null; folders: string[] };
export interface GitRepos extends Repos {
  commits(
    place: Place,
    options: { ref?: string; path?: string; since?: number; limit?: number },
    actor?: Actor,
  ): Promise<GitCommit[]>;
  diff(place: Place, commit: string): Promise<string>;
  commit(
    place: Place,
    args: { branch: string; from?: string; message: string; files: GitWrite[]; author?: GitAuthor },
    actor: Actor,
  ): Promise<GitWritten>;
  propose(
    place: Place,
    args: { branch: string; into: string; title: string; text: string },
    actor: Actor,
  ): Promise<{ id: string; link: string }>;
  pull(place: Pick<Place, 'connection' | 'repo'>, id: string, actor?: Actor): Promise<GitPull>;
  merge(place: Pick<Place, 'connection' | 'repo'>, id: string, actor: Actor): Promise<{ commit: string }>;
  close(place: Pick<Place, 'connection' | 'repo'>, id: string, actor: Actor): Promise<void>;
  forget(place: Pick<Place, 'connection' | 'repo'>): void;
}

const FOUND_MS = 10 * 60_000;
const NOT_FOUND_MS = 30_000;
const FRESH_MS = 15_000;
const LARGEST_KEPT = 200_000;
const MOST_KEPT = 300;

class Kept<T> {
  readonly #most: number;
  readonly #entries = new Map<string, { until: number; value: Promise<T> }>();

  constructor(most: number) {
    this.#most = most;
  }

  get(key: string, make: () => Promise<T>, lasts: (value: T) => number): Promise<T> {
    const known = this.#entries.get(key);
    if (known && known.until > Date.now()) return known.value;
    const value = make();
    const entry = { until: Number.POSITIVE_INFINITY, value };
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    if (this.#entries.size > this.#most) this.#entries.delete(this.#entries.keys().next().value!);
    value.then(
      (done) => {
        const time = lasts(done);
        if (time > 0) entry.until = Date.now() + time;
        else if (this.#entries.get(key) === entry) this.#entries.delete(key);
      },
      () => {
        if (this.#entries.get(key) === entry) this.#entries.delete(key);
      },
    );
    return value;
  }

  drop(start: string): void {
    for (const key of this.#entries.keys()) if (key.startsWith(start)) this.#entries.delete(key);
  }
}

export const createRepos = (core: Core): GitRepos => {
  const log = core.log('git');
  const places = new Kept<Place | null>(200);
  const trees = new Kept<GitFile[]>(20);
  const texts = new Kept<string>(MOST_KEPT);
  const reader = (): Actor => ({ me: core.access.system('git') });
  const ask = <T>(connection: string, what: string | string[], args: object, actor = reader()) =>
    core.plugins.call<T>(connection, ['git', what].flat(), args as Json, actor);
  const pullsOf = (plugin: string): PullName | null => {
    const pulls = core.plugins.loaded(plugin)?.plugin.git?.pulls;
    return pulls ? (pulls.name ?? 'pull request') : null;
  };
  const keyOf = ({ connection, repo }: Pick<Place, 'connection' | 'repo'>) => `${connection}\0${repo}\0`;

  const search = async (address: string): Promise<Place | null> => {
    const connections = core.plugins.providers('git');
    const answers = await Promise.allSettled(
      connections.map(async ({ connection, plugin }) => {
        const found = await ask<GitRepo | null>(connection, 'find', { address });
        const folders = core.plugins.loaded(plugin)?.plugin.git?.folders ?? [];
        return found && { ...found, connection, pulls: pullsOf(plugin), folders };
      }),
    );
    const found = answers.flatMap((answer) => (answer.status === 'fulfilled' && answer.value ? [answer.value] : []));
    const asked = repoAddress(address)!;
    const fits = ({ connection }: Place) => {
      const one = core.plugins.connection(connection);
      const fields = one ? (core.plugins.loaded(one.plugin)?.entry.connect?.fields ?? {}) : {};
      const name = Object.keys(fields).find((key) => fields[key]!.type === 'address');
      const own = name && one?.fields[name] ? repoAddress(`${one.fields[name].replace(/\/+$/, '')}/x`) : undefined;
      return Number(own !== undefined && own.web === asked.web && isSameServer(own, asked));
    };
    const best = found.sort(
      (a, b) => fits(b) - fits(a) || Number(b.sure) - Number(a.sure) || Number(b.writes) - Number(a.writes),
    )[0];
    if (best) return best;
    const failed = answers.find((answer) => answer.status === 'rejected');
    if (failed) {
      log.debug('A git connection did not answer', { reason: messageOf(failed.reason) });
      throw failed.reason;
    }
    return null;
  };
  const find = (address: string) => {
    const asked = repoAddress(address);
    if (!asked) return Promise.resolve(null);
    return places.get(
      `${asked.scheme} ${asked.host}:${asked.port ?? ''}/${asked.path}`,
      () => search(address),
      (place) => (place ? FOUND_MS : NOT_FOUND_MS),
    );
  };
  const need = async (address: string) => {
    const place = await find(address);
    if (place) return place;
    throw new HostError('missing', `No connected git plugin knows ${repoAddress(address)?.path ?? 'this repository'}`);
  };
  for (const event of ['connection', 'plugin'] as const) core.bus.on(event, () => places.drop(''));

  const treeOf = async (address: string, { ref, path }: { ref?: string; path?: string } = {}) => {
    const place = await need(address);
    const at = ref || place.branch;
    return trees.get(
      `${keyOf(place)}${at}\0${path ?? ''}`,
      () => ask<GitFile[]>(place.connection, 'tree', { repo: place.repo, ref: at, path }),
      () => FRESH_MS,
    );
  };
  const readOf = async (address: string, path: string, ref?: string) => {
    const place = await need(address);
    const at = ref || place.branch;
    const fixed = /^[0-9a-f]{40,64}$/.test(at);
    return texts.get(
      `${keyOf(place)}${at}\0${path}`,
      () => ask<string>(place.connection, 'read', { repo: place.repo, path, ref: at }),
      (text) => (text.length > LARGEST_KEPT ? 0 : fixed ? FOUND_MS : FRESH_MS),
    );
  };
  const forget = (place: Pick<Place, 'connection' | 'repo'>) => {
    trees.drop(keyOf(place));
    texts.drop(keyOf(place));
    core.plugins.refresh(place.connection);
  };

  return {
    find,
    tree: treeOf,
    read: readOf,
    forget,
    commits: ({ connection, repo }, options, actor) => ask(connection, 'commits', { repo, ...options }, actor),
    diff: ({ connection, repo }, commit) => ask(connection, 'diff', { repo, commit }),
    async commit(place, args, actor) {
      const written = await ask<GitWritten>(place.connection, 'commit', { repo: place.repo, ...args }, actor);
      forget(place);
      return written;
    },
    propose: ({ connection, repo }, args, actor) => ask(connection, ['pulls', 'propose'], { repo, ...args }, actor),
    pull: ({ connection, repo }, id, actor) => ask(connection, ['pulls', 'pull'], { repo, id }, actor),
    async merge(place, id, actor) {
      const merged = await ask<{ commit: string }>(
        place.connection,
        ['pulls', 'merge'],
        { repo: place.repo, id },
        actor,
      );
      forget(place);
      return merged;
    },
    async close(place, id, actor) {
      await ask(place.connection, ['pulls', 'close'], { repo: place.repo, id }, actor);
      forget(place);
    },
  };
};
