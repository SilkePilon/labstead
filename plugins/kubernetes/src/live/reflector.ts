import { type AnyLab, eachPage, explain, statusOf } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { pathOf, type Resource } from '../api/resources.ts';
import type { Slim } from './types.ts';

export type Access = 'new' | 'open' | 'denied' | 'absent' | 'lost';
export interface Source<S extends Slim> {
  resource: Resource;
  slim(thing: Thing): S;
  fields?: string;
  labels?: string;
  most?: number;
}
export type Scope = string | undefined;

const WATCH_SECONDS = 280;
const SILENT = (WATCH_SECONDS + 30) * 1000;
const AGAIN = 600_000;
const LONGEST_WAIT = 60_000;

const named = (error: unknown): Access => {
  const status = statusOf(error);
  if (status === 403) return 'denied';
  return status === 404 || status === 405 ? 'absent' : 'lost';
};

interface WatchLine {
  type: 'ADDED' | 'MODIFIED' | 'DELETED' | 'BOOKMARK' | 'ERROR';
  object: Thing & { code?: number };
}

export class Reflector<S extends Slim = Slim> {
  readonly source: Source<S>;
  access: Access = 'new';
  problem: string | undefined;
  listedAt = 0;
  requests = 0;
  #items = new Map<string, S>();
  #versions = new Map<Scope, string>();

  constructor(source: Source<S>) {
    this.source = source;
  }

  get all(): S[] {
    return [...this.#items.values()];
  }
  get size(): number {
    return this.#items.size;
  }

  async list(lab: AnyLab, scopes: Scope[]): Promise<Access> {
    const results = await Promise.all(scopes.map((scope) => this.#list(lab, scope)));
    if (results.includes('open')) this.access = 'open';
    else this.access = results[0] ?? 'denied';
    return this.access;
  }

  async #list(lab: AnyLab, scope: Scope): Promise<Access> {
    const { resource, slim, fields, labels } = this.source;
    const fresh = new Map<string, S>();
    try {
      this.requests++;
      const version = await eachPage(lab, resource, { space: scope, fields, labels }, (things) => {
        for (const thing of things) fresh.set(thing.metadata.uid, slim(thing));
      });
      for (const [id, item] of this.#items) if (scope === undefined || item.space === scope) this.#items.delete(id);
      for (const [id, item] of fresh) this.#items.set(id, item);
      this.#trim();
      this.#versions.set(scope, version);
      this.listedAt = Date.now();
      this.problem = undefined;
      return 'open';
    } catch (error) {
      this.#versions.delete(scope);
      this.problem = explain(error).message;
      return named(error);
    }
  }

  async follow(lab: AnyLab, scope: Scope, changed: () => void): Promise<void> {
    let failures = 0;
    while (!lab.signal.aborted) {
      if (!this.#versions.has(scope)) {
        const access = await this.list(lab, [scope]);
        changed();
        if (access === 'denied' || access === 'absent') {
          await lab.sleep(AGAIN);
          continue;
        }
        if (access === 'lost') {
          await lab.sleep(Math.min(LONGEST_WAIT, 1000 * 2 ** failures++) * (0.7 + Math.random() * 0.6));
          continue;
        }
      }
      const startedAt = Date.now();
      try {
        await this.#watch(lab, scope, changed);
        failures = 0;
      } catch (error) {
        if (lab.signal.aborted) return;
        if (statusOf(error) === 410 || named(error) !== 'lost') this.#versions.delete(scope);
        if (Date.now() - startedAt > LONGEST_WAIT) failures = 0;
      }
      if (Date.now() - startedAt < 2000)
        await lab.sleep(Math.min(LONGEST_WAIT, 1000 * 2 ** failures++) * (0.7 + Math.random() * 0.6));
    }
  }

  async #watch(lab: AnyLab, scope: Scope, changed: () => void): Promise<void> {
    const { resource, fields, labels } = this.source;
    this.requests++;
    const answer = await lab.fetch(pathOf(resource, scope), {
      query: {
        watch: true,
        allowWatchBookmarks: true,
        resourceVersion: this.#versions.get(scope),
        timeoutSeconds: WATCH_SECONDS,
        ...(fields ? { fieldSelector: fields } : {}),
        ...(labels ? { labelSelector: labels } : {}),
      },
      timeout: '30s',
      signal: AbortSignal.timeout(SILENT),
    });
    if (!answer.ok) {
      this.#versions.delete(scope);
      return;
    }
    for await (const line of answer.lines()) {
      if (line === '') continue;
      const { type, object } = JSON.parse(line) as WatchLine;
      if (type === 'ERROR') {
        this.#versions.delete(scope);
        return;
      }
      this.#versions.set(scope, object.metadata.resourceVersion ?? '');
      if (type === 'BOOKMARK') continue;
      if (type === 'DELETED') this.#items.delete(object.metadata.uid);
      else {
        const { uid } = object.metadata;
        const before = this.#items.get(uid);
        const after = this.source.slim(object);
        this.#items.set(uid, after);
        if (before && JSON.stringify(before) === JSON.stringify(after)) continue;
        this.#trim();
      }
      changed();
    }
  }

  #trim(): void {
    const { most } = this.source;
    if (most === undefined) return;
    for (const id of this.#items.keys()) {
      if (this.#items.size <= most) return;
      this.#items.delete(id);
    }
  }
}
