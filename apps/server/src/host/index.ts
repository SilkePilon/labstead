import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import type { Value } from '@labstead/sandbox';
import { HostError } from '@labstead/sdk/runtime';
import { calls, type Run } from './calls.ts';
import { stopReason } from './faults.ts';
import { Allowance } from './limits.ts';
import { LinkState } from './link-state.ts';
import { createRepoCalls } from './repo/index.ts';
import { Store } from './repo/store.ts';
import { type FindWays, Ways } from './through/index.ts';
import type { Call, Host, HostContext, Link, Trust } from './types.ts';
import { Work } from './work.ts';

export type { FindWays, Way } from './through/index.ts';
export type { Callbacks, Host, HostContext, Link, Seen, SessionAnswer, Trust } from './types.ts';

interface Shared {
  state: LinkState;
  mark: string;
  boxes: Set<string>;
}

const TUNNELS = 'tunnels';
const markOf = ({ openSession, app, ...link }: Link) =>
  createHash('sha256').update(JSON.stringify(link)).digest('base64');

class PluginHost implements Host {
  #trust: Trust;
  #allowances = new Map<string, Allowance>();
  #links = new Map<string, Shared>();
  #calls: Record<string, Run>;
  #copies: Store;
  #ways: Ways;

  constructor(trust: Trust, copies: string, ways: FindWays) {
    this.#trust = trust;
    this.#ways = new Ways(ways, (link) => this.#link(link, TUNNELS));
    this.#copies = new Store(copies);
    const repo = Object.entries(createRepoCalls(this.#copies)).map(([name, run]) => [`repo.${name}`, run as Run]);
    this.#calls = { ...calls, ...Object.fromEntries(repo) };
  }

  async call({ box, name, args, signal }: Call, context: HostContext): Promise<Value> {
    const run = Object.hasOwn(this.#calls, name) ? this.#calls[name] : undefined;
    if (!run) throw new HostError('input', `lab has no ${name}`);
    const work = new Work(this.#link(context.link, box), context, this.#allowance(box), signal);
    try {
      return await run(work, ...args);
    } catch (error) {
      if (error instanceof HostError) throw this.#clean(error, work);
      if (work.signal.aborted) throw stopReason(work.signal);
      throw error;
    }
  }

  open(place: { host: string; port: number }, app: string | undefined, signal: AbortSignal): Promise<Duplex> {
    return this.#ways.dial({ ...place, anywhere: true, typed: true }, { id: `look ${app}`, via: 'http', app }, signal);
  }

  closeBox(box: string): void {
    this.#allowances.get(box)?.close();
    this.#allowances.delete(box);
    for (const [id, { boxes }] of this.#links) {
      if (boxes.delete(box) && boxes.size === 0) this.closeLink(id);
    }
  }

  closeLink(link: string): void {
    this.#links.get(link)?.state.close();
    this.#links.delete(link);
  }

  dropCopies(link: string): Promise<void> {
    return this.#copies.drop(link);
  }

  close(): void {
    for (const box of [...this.#allowances.keys()]) this.closeBox(box);
    for (const link of [...this.#links.keys()]) this.closeLink(link);
  }

  #allowance(box: string): Allowance {
    let allowance = this.#allowances.get(box);
    if (!allowance) this.#allowances.set(box, (allowance = new Allowance()));
    return allowance;
  }

  #link(link: Link, box: string): LinkState {
    const mark = markOf(link);
    let shared = this.#links.get(link.id);
    if (shared && shared.mark !== mark) {
      this.closeLink(link.id);
      shared = undefined;
    }
    if (!shared)
      this.#links.set(
        link.id,
        (shared = { state: new LinkState(link, this.#trust, this.#ways), mark, boxes: new Set() }),
      );
    shared.state.app = link.app;
    shared.boxes.add(box);
    return shared.state;
  }

  #clean(error: HostError, work: Work): HostError {
    const text = JSON.stringify([error.message, error.details ?? null]);
    const clean = work.redactor.text(text);
    if (clean === text) return error;
    const [message, details] = JSON.parse(clean) as [string, Record<string, unknown> | null];
    return Object.assign(Object.create(Object.getPrototypeOf(error)), error, {
      message,
      details: details ?? undefined,
    });
  }
}

export const createHost = ({
  trust,
  copies = join(tmpdir(), 'labstead-repos'),
  ways = () => [],
}: {
  trust: Trust;
  copies?: string;
  ways?: FindWays;
}): Host => new PluginHost(trust, copies, ways);
