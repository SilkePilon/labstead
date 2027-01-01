import type { ChangedTrust, Connection, Link as LinkState, PluginState } from '@labstead/protocol';
import type { Box, Boxes, Value } from '@labstead/sandbox';
import type { FieldInfo, Json } from '@labstead/sdk';
import type { Actor, Core, Log } from '../core.ts';
import type { Host, HostContext, Link, SessionAnswer } from '../host/types.ts';
import { Problem } from '../problem.ts';
import type { Shelved } from './bundles.ts';
import { type Fault, readFault } from './faults.ts';
import { type Cost, intervalOf, knockAfter, reconnectAfter, retryAfter, unseenInterval } from './pace.ts';
import type { Stored } from './rows.ts';
import type { Runs } from './runs.ts';
import { type Schedule, spread } from './schedule.ts';
import { hashOf, MINUTE, readEvery, SECOND } from './time.ts';

const LIMITS = { memoryMb: 64, sliceMs: 500, messageMb: 8 };
const TEST_MS = 25 * SECOND;
const CALL_MS = 30 * SECOND;
const STAGGER = 120;
const STABLE = MINUTE;
const LONG_STABLE = 10 * MINUTE;
export const INBOX = '__inbox';
const isOlder = (a: Stored, b: Stored) => a.since < b.since || (a.since === b.since && a.id < b.id);
const hidden = (name: string) => name.startsWith('__');

export interface Around {
  core: Core;
  boxes(): Boxes;
  host: Host;
  schedule: Schedule;
  runs: Runs;
  log: Log;
  live: boolean;
  now(): number;
  seen(): boolean;
  shelved(plugin: string): Shelved | undefined;
  state(plugin: string): PluginState | undefined;
  parent(stored: Stored): Runner | undefined;
  callbacks(runner: Runner, actor: Actor | undefined): HostContext['callbacks'];
  inbox(token: string): string;
  changed(runner: Runner): void;
  twin(stored: Stored, instance: string): Runner | undefined;
  saved(stored: Stored): void;
}
export interface Facts {
  name?: string;
  version?: string;
  about?: string;
  cannot?: string[];
  same?: string;
}
interface Progress {
  failures: number;
  fault: Fault | undefined;
  answered: boolean;
  cost: Cost;
  last: number;
  kinds: Set<string>;
  final: boolean;
}
export interface CallHow {
  actor?: Actor;
  timeoutMs?: number;
  signal?: AbortSignal;
  opening?: boolean;
}

export const instanceOf = ({ same }: Facts): string | undefined => {
  const text = typeof same === 'number' ? String(same) : same;
  return typeof text === 'string' && text.trim() !== '' ? text.trim().slice(0, 300) : undefined;
};

export const isStream = (value: unknown): value is AsyncIterable<Value> =>
  value !== null && typeof value === 'object' && Symbol.asyncIterator in value;
const isMarked = (value: unknown) => value !== undefined && value !== null;

export class Runner {
  stored: Stored;
  state: LinkState = 'connecting';
  fault: string | undefined;
  facts: Facts = {};
  checked: number | null = null;
  app: string | undefined;
  changed: ChangedTrust | undefined;
  #around: Around;
  #linkId: string;
  #box: Box | undefined;
  #boxFor = '';
  #life = 0;
  #failures = 0;
  #crashes = 0;
  #openedAt = 0;
  #watching: AbortController | undefined;
  #watchFailures = 0;
  #progress = new Map<string, Progress>();
  #told = new Set<string>();
  #complaint: string | undefined;

  constructor(stored: Stored, around: Around, linkId = stored.id) {
    this.stored = stored;
    this.#around = around;
    this.#linkId = linkId;
  }

  get id(): string {
    return this.stored.id;
  }
  get shelved(): Shelved {
    const shelved = this.#around.shelved(this.stored.plugin);
    if (!shelved) throw new Problem(404, 'missing', `The plugin ${this.stored.plugin} is not installed`);
    return shelved;
  }
  get memory(): number {
    return this.#box?.usage().memoryBytes ?? 0;
  }
  get fields(): Record<string, string> {
    return { ...this.stored.fields, ...this.stored.secrets };
  }
  get config(): Record<string, string> {
    return { ...this.#around.parent(this.stored)?.config, ...this.stored.fields };
  }
  get owner(): Runner {
    const parent = this.#around.parent(this.stored);
    return parent && !this.shelved.plugin.connect?.via ? parent.owner : this;
  }
  get title(): string {
    const { name } = this.shown;
    const own = this.shelved.entry.name;
    return name === own ? own : `${own} on ${name}`;
  }
  get isReady(): boolean {
    return this.state === 'connected' && this.#box !== undefined && this.#box.dead === undefined;
  }
  get boxId(): string | undefined {
    return this.#box?.id;
  }

  missing(): string[] {
    const fields = (this.shelved.plugin.connect?.fields ?? {}) as Record<string, FieldInfo>;
    const filled = this.fields;
    return Object.entries(fields)
      .filter(([name, field]) => !field.optional && !filled[name] && field.default === undefined)
      .map(([name]) => name);
  }

  get shown(): Connection {
    const { stored, facts } = this;
    const { entry } = this.shelved;
    const inbox = stored.secrets[INBOX];
    return {
      id: stored.id,
      plugin: stored.plugin,
      name: stored.name || facts.name || entry.name,
      state: this.state,
      ...(this.fault === undefined ? {} : { fault: this.fault }),
      ...(facts.about ? { about: facts.about } : {}),
      ...(facts.version ? { version: facts.version } : {}),
      fields: stored.fields,
      filled: Object.keys(stored.secrets).filter((name) => !hidden(name)),
      ...(this.changed ? { changed: this.changed } : {}),
      ...(facts.cannot?.length ? { cannot: facts.cannot } : {}),
      ...(stored.app || this.app ? { app: stored.app || this.app } : {}),
      ...(stored.machine ? { machine: stored.machine } : {}),
      ...(stored.parent ? { of: stored.parent } : {}),
      ...(inbox ? { inbox: this.#around.inbox(inbox) } : {}),
      from: stored.from,
      since: stored.since,
      checked: this.checked,
    };
  }

  start(): void {
    this.#complaint = undefined;
    this.#halt();
    this.#failures = 0;
    this.#progress.clear();
    if (this.missing().length > 0) {
      this.#closeBox();
      this.#set('waiting');
      return;
    }
    const parent = this.#around.parent(this.stored);
    if (this.stored.parent !== undefined && !parent?.isReady) {
      const failed = parent?.state === 'failed' || parent?.state === 'refused';
      this.#set(failed ? 'failed' : 'connecting', failed ? `${parent.shown.name} is not connected` : undefined);
      return;
    }
    this.#set('connecting');
    this.#openAt(hashOf(this.id) % 300);
  }

  stop(state: LinkState = 'off'): void {
    this.#halt();
    this.#closeBox();
    this.#around.host.closeLink(this.#linkId);
    this.#set(state);
  }

  retry(): void {
    if (this.state === 'failed' || this.state === 'refused') this.#openAt(0);
  }

  learn(facts: Facts): void {
    const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value.slice(0, 200) : undefined);
    this.facts = {
      name: text(facts.name),
      version: text(facts.version),
      about: text(facts.about),
      cannot: Array.isArray(facts.cannot) ? facts.cannot.map(String) : undefined,
    };
  }

  async probe(): Promise<Facts> {
    try {
      await this.#openBox();
      return await this.#test();
    } finally {
      this.#closeBox();
      this.#around.host.closeLink(this.#linkId);
    }
  }

  async call(path: string[], args: Value[] = [], how: CallHow = {}): Promise<Value> {
    const box = this.#box;
    if (!box || box.dead) {
      throw new Problem(503, 'offline', this.fault ?? `${this.shown.name} is not connected`);
    }
    const { actor, signal, opening = false, timeoutMs = CALL_MS } = how;
    const run = this.#around.runs.begin({ runner: this, actor, opening });
    try {
      const value = await box.call(path, [this.#start(), ...args], { scope: run.scope, timeoutMs, signal });
      if (!isStream(value)) {
        run.end();
        return value;
      }
      signal?.addEventListener('abort', run.end, { once: true });
      return ending(value, run.end);
    } catch (error) {
      run.end();
      throw error;
    }
  }

  context(actor: Actor | undefined, opening: boolean): HostContext {
    const { plugin } = this.shelved;
    return {
      link: this.link(),
      fields: this.fields,
      secrets: Object.keys(this.stored.secrets).filter((name) => !hidden(name)),
      reach: plugin.reach ?? [],
      opening,
      callbacks: this.#around.callbacks(this, actor),
    };
  }

  link(): Link {
    const { owner } = this;
    if (owner !== this) return owner.link();
    const { connect } = this.shelved.plugin;
    const infos = Object.entries((connect?.fields ?? {}) as Record<string, FieldInfo>);
    const fields = this.fields;
    const place = infos.find(([name]) => name === 'address') ?? infos.find(([, { type }]) => type === 'address');
    const typed = place && fields[place[0]];
    const address = typed ?? place?.[1].default?.toString();
    return {
      id: this.#linkId,
      via: connect?.via ?? (connect ? 'http' : 'none'),
      fields,
      ...(address ? { address } : {}),
      ...(typed ? { typed: true } : {}),
      ...(this.stored.app ? { app: this.stored.app } : {}),
      ...(connect?.headers ? { headers: connect.headers } : {}),
      ...(connect?.query ? { query: connect.query } : {}),
      ...(connect?.basic ? { basic: connect.basic } : {}),
      ...(connect?.cookies === undefined ? {} : { cookies: connect.cookies }),
      ...(isMarked(connect?.session) ? { openSession: (signal) => this.#session(signal) } : {}),
    };
  }

  refresh({ collector, kind, final = false }: { collector?: string; kind?: string; final?: boolean } = {}): void {
    if (this.state !== 'connected') {
      this.retry();
      return;
    }
    const { plugin } = this.shelved;
    for (const [id, spec] of Object.entries(plugin.collect ?? {})) {
      if (collector !== undefined && collector !== id) continue;
      const progress = this.#progressOf(id);
      const gives = spec.gives?.map((key) => this.kindOf(key)) ?? [...progress.kinds];
      if (kind !== undefined && gives.length > 0 && !gives.includes(kind)) continue;
      if (collector === undefined && kind === undefined && readEvery(spec.every) > 2 * MINUTE) continue;
      if (final) progress.final = true;
      this.#collectAt(id, Math.max(this.#around.now(), progress.last + SECOND));
    }
  }

  catchUp(): void {
    if (this.state !== 'connected') return;
    for (const [id, { last }] of this.#progress) {
      const due = last + this.#interval(id);
      if (due <= this.#around.now()) this.#collectAt(id, this.#around.now() + (hashOf(`${this.id}/${id}`) % SECOND));
    }
  }

  kindOf(key: string): string {
    return this.shelved.plugin.provides?.[key]?.id ?? key;
  }

  take(collector: string, answer: unknown, details: boolean, final: boolean): string[] {
    if (answer === null || typeof answer !== 'object') return [];
    const items: Record<string, Json[]> = {};
    const { provides = {} } = this.shelved.plugin;
    const faults: string[] = [];
    for (const [key, value] of Object.entries(answer)) {
      if (value === undefined) continue;
      if (!Object.hasOwn(provides, key)) {
        faults.push(`${key} is not in provides`);
        continue;
      }
      items[this.kindOf(key)] = value === null ? [] : Array.isArray(value) ? value : [value as Json];
    }
    const { plugin, id: connection } = { plugin: this.stored.plugin, id: this.id };
    const applied = this.#around.core.items.apply({ plugin, connection, collector, details, final, items });
    this.#tell(collector, [...faults, ...applied.faults]);
    return Object.keys(items);
  }

  #start() {
    const { stored } = this;
    const { entry } = this.shelved;
    const defaults = Object.entries(entry.settings).flatMap(([name, field]) =>
      field.default === undefined ? [] : [[name, field.default] as const],
    );
    const inbox = stored.secrets[INBOX];
    return {
      connection: {
        id: stored.id,
        name: this.shown.name,
        ...(stored.app || this.app ? { app: stored.app || this.app } : {}),
        ...(stored.machine ? { machine: stored.machine } : {}),
      },
      config: this.config,
      settings: { ...Object.fromEntries(defaults), ...this.#around.state(stored.plugin)?.settings } as Value,
      ...(inbox ? { inbox: this.#around.inbox(inbox) } : {}),
    };
  }

  async #session(signal: AbortSignal): Promise<SessionAnswer> {
    return ((await this.call(['connect', 'session'], [], { signal, opening: true })) ?? {}) as SessionAnswer;
  }

  #halt(): void {
    this.#life++;
    this.#watching?.abort();
    this.#watching = undefined;
    this.#around.schedule.drop(`${this.id}/`);
  }

  #closeBox(): void {
    const box = this.#box;
    this.#box = undefined;
    if (!box) return;
    box.close();
    this.#around.host.closeBox(box.id);
  }

  async #openBox(): Promise<void> {
    const { entry, hash, read } = this.shelved;
    if (this.#box && !this.#box.dead && this.#boxFor === hash) return;
    this.#closeBox();
    const { code, map } = await read();
    this.#box = await this.#around.boxes().open({
      ...{ plugin: entry.id, code, limits: LIMITS },
      ...(this.#around.live && map ? { sourceMap: map } : {}),
    });
    this.#boxFor = hash;
    this.#openedAt = this.#around.now();
  }

  async #test(): Promise<Facts> {
    if (!isMarked(this.shelved.plugin.connect?.test)) return {};
    return ((await this.call(['connect', 'test'], [], { timeoutMs: TEST_MS })) ?? {}) as Facts;
  }

  #openAt(wait: number): void {
    const life = this.#life;
    this.#around.schedule.at(`${this.id}/open`, this.#around.now() + wait, async () => {
      try {
        if (life !== this.#life) return;
        await this.#openBox();
        const facts = await this.#test();
        if (life === this.#life) this.#connected(facts);
      } catch (error) {
        if (life === this.#life) this.#lost(readFault(error));
      }
    });
  }

  #connected(facts: Facts): void {
    const instance = instanceOf(facts);
    const twin = instance === undefined ? undefined : this.#around.twin(this.stored, instance);
    if (twin && isOlder(twin.stored, this.stored)) {
      this.#halt();
      this.#failures++;
      this.#around.core.items.drop(this.id);
      this.#set('failed', `Already connected as ${twin.title}`);
      this.#openAt(knockAfter(this.#failures));
      return;
    }
    if (this.stored.instance !== instance) {
      this.stored.instance = instance;
      this.#around.saved(this.stored);
    }
    this.#failures = 0;
    this.#watchFailures = 0;
    this.changed = undefined;
    this.learn(facts);
    this.checked = this.#around.now();
    this.#progress.clear();
    this.#partial();
    const { plugin } = this.shelved;
    Object.keys(plugin.collect ?? {}).forEach((id, index) => {
      this.#progressOf(id);
      this.#collectAt(id, this.#around.now() + index * STAGGER);
    });
    if (isMarked(plugin.watch)) void this.#watch();
  }

  #lost(fault: Fault): void {
    if (fault.restarted) {
      this.#halt();
      this.#openAt(SECOND);
      return;
    }
    this.#halt();
    this.#failures++;
    const refused = fault.code === 'login';
    this.#set(refused ? 'refused' : 'failed', fault.text);
    this.#openAt(refused ? knockAfter(this.#failures) : reconnectAfter(this.#failures));
  }

  died(box: Box, error: unknown): void {
    if (box !== this.#box) return;
    const fault = readFault(error);
    const age = this.#around.now() - this.#openedAt;
    this.#crashes = age > LONG_STABLE ? 1 : this.#crashes + 1;
    this.#closeBox();
    this.#halt();
    this.#set('failed', fault.text);
    this.#openAt(reconnectAfter(this.#crashes));
  }

  #progressOf(id: string): Progress {
    let progress = this.#progress.get(id);
    if (!progress) {
      progress = {
        failures: 0,
        fault: undefined,
        answered: false,
        cost: { wall: 0, busy: 0 },
        last: 0,
        kinds: new Set(),
        final: false,
      };
      this.#progress.set(id, progress);
    }
    return progress;
  }

  #interval(id: string): number {
    const { entry } = this.shelved;
    const state = this.#around.state(this.stored.plugin);
    const collectors = entry.collectors;
    const spec = collectors.find((one) => one.id === id);
    const every = readEvery(spec?.every ?? '1m');
    const fastest = Math.min(...collectors.map((one) => readEvery(one.every)));
    const chosen =
      spec?.setting === undefined
        ? undefined
        : (state?.settings[spec.setting] ?? entry.settings[spec.setting]?.default);
    const own =
      typeof chosen === 'number' ? chosen * SECOND : typeof chosen === 'string' ? readEvery(chosen, every) : null;
    const interval = intervalOf(every, fastest, state?.refresh ?? null, own);
    return this.#around.seen() ? interval : unseenInterval(interval, this.#progressOf(id).cost);
  }

  #collectAt(id: string, due: number): void {
    const life = this.#life;
    this.#around.schedule.at(`${this.id}/collect/${id}`, due, async () => {
      if (life === this.#life) await this.#collect(id, life);
    });
  }

  async #collect(id: string, life: number): Promise<void> {
    const { now } = this.#around;
    const key = `${this.id}/${id}`;
    const progress = this.#progressOf(id);
    const details = this.shelved.plugin.collect?.[id]?.details ?? false;
    const started = now();
    const busy = this.#box?.usage().busyMs ?? 0;
    const { final } = progress;
    progress.last = started;
    progress.final = false;
    const interval = this.#interval(id);
    try {
      const timeoutMs = Math.min(2 * MINUTE, Math.max(20 * SECOND, interval));
      const answer = await this.call(['collect', id, 'run'], [], { timeoutMs });
      if (life !== this.#life) return;
      for (const kind of this.take(id, answer, details, final)) progress.kinds.add(kind);
      const spent = (this.#box?.usage().busyMs ?? busy) - busy;
      const mix = (before: number, next: number) => (before === 0 ? next : before * 0.7 + next * 0.3);
      progress.cost = { wall: mix(progress.cost.wall, now() - started), busy: mix(progress.cost.busy, spent) };
      Object.assign(progress, { failures: 0, fault: undefined, answered: true });
      this.#failures = 0;
      this.checked = now();
      this.#partial();
      this.#collectAt(id, spread(key, started, this.#interval(id)));
    } catch (error) {
      if (life !== this.#life) return;
      if (final) progress.final = true;
      this.#stumble(id, progress, readFault(error), interval);
    }
  }

  #stumble(id: string, progress: Progress, fault: Fault, interval: number): void {
    const { now, log } = this.#around;
    if (fault.restarted) {
      this.#collectAt(id, now() + SECOND);
      return;
    }
    progress.failures++;
    progress.fault = fault;
    log.debug('A collector failed', { connection: this.id, collector: id, code: fault.code, fault: fault.text });
    const all = [...this.#progress.values()];
    const hopeless = all.every(({ failures }) => failures > 0) && progress.failures >= 2;
    if (fault.wide) this.#failures++;
    if (fault.code === 'changed' || (fault.wide && this.#failures >= 2) || hopeless) {
      this.#failures = 0;
      this.#lost(fault);
      return;
    }
    if (!fault.wide) this.#partial();
    this.#collectAt(id, now() + (fault.wide ? 3 * SECOND : retryAfter(progress.failures, interval)));
  }

  #partial(): void {
    const broken = [...this.#progress.values()].find(({ fault, failures }) => fault && !fault.wide && failures >= 2);
    this.#set('connected', broken?.fault?.text ?? this.#complaint);
  }

  complain(fault: string | undefined): void {
    if (this.#complaint === fault) return;
    this.#complaint = fault;
    if (this.state === 'connected') this.#partial();
  }

  async #watch(): Promise<void> {
    const { now, schedule, log } = this.#around;
    const life = this.#life;
    const controller = new AbortController();
    this.#watching = controller;
    const started = now();
    let fault: Fault | undefined;
    try {
      await this.call(['watch'], [], { timeoutMs: Number.POSITIVE_INFINITY, signal: controller.signal });
    } catch (error) {
      fault = readFault(error);
    }
    if (life !== this.#life) return;
    if (now() - started > STABLE) this.#watchFailures = 0;
    this.#watchFailures++;
    if (fault && !fault.restarted) {
      log.debug('A watch ended', { connection: this.id, code: fault.code, fault: fault.text });
      const alone = Object.keys(this.shelved.plugin.collect ?? {}).length === 0;
      if (alone && (fault.wide || this.#watchFailures >= 3)) {
        this.#lost(fault);
        return;
      }
    }
    const wait = fault?.restarted ? SECOND : reconnectAfter(this.#watchFailures) / 5;
    schedule.at(`${this.id}/watch`, now() + wait, async () => {
      if (life === this.#life) void this.#watch();
    });
  }

  #tell(collector: string, faults: string[]): void {
    const { log, live } = this.#around;
    for (const fault of faults) {
      const key = `${collector} ${fault}`;
      if (this.#told.has(key) || this.#told.size > 200) continue;
      this.#told.add(key);
      log[live ? 'warn' : 'debug'](`${this.stored.plugin} ${collector}: ${fault}`, { connection: this.id });
    }
  }

  #set(state: LinkState, fault?: string): void {
    const changed = this.state !== state || this.fault !== fault;
    this.state = state;
    this.fault = fault;
    if (changed || state === 'connected') this.#around.changed(this);
  }
}

async function* ending(stream: AsyncIterable<Value>, end: () => void): AsyncGenerator<Value> {
  try {
    yield* stream;
  } finally {
    end();
  }
}
