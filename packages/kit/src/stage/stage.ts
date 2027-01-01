import { type Box, type Boxes, type LogLine as BoxLog, createBoxes, type Value } from '@labstead/sandbox';
import type { FieldInfo, Item, Json, Kind, LogLine, LogQuery, RunOptions, RunResult } from '@labstead/sdk';
import { checkItems, type Problem } from '@labstead/sdk/check';
import { kindsOf } from '@labstead/sdk/manifest';
import { milliseconds } from '@labstead/sdk/runtime';
import type { Built } from '../build/index.ts';
import { KitError } from '../error.ts';
import type { Callbacks, Network } from './network.ts';

export type Drafts = Record<string, Record<string, unknown>[]>;
export interface Collection {
  collector: string;
  took: number;
  items: Drafts;
  problems: Problem[];
  error?: unknown;
}
export interface Done {
  result: unknown;
  steps: string[];
  notes: string[];
  lines: string[];
}
export interface StageOptions {
  built: Built;
  network: Network;
  fields?: Record<string, string>;
  settings?: Record<string, Json>;
  keep?: Map<string, Json>;
  seen?: Record<string, object[]>;
  run?: (target: string, command: string, options: RunOptions) => RunResult | Promise<RunResult>;
  boxes?: Boxes;
  onLog?(line: BoxLog): void;
  onPublish?(collection: Collection): void;
  onRefresh?(collector: string | undefined): void;
  onStep?(text: string, done: number | undefined): void;
  onPrint?(text: string): void;
}

const CONNECTION = 'kit';
const asList = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value as Record<string, unknown>];

const defaultsOf = (fields: Record<string, FieldInfo>) =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([key, { default: value }]) => (value === undefined ? [] : [[key, value]])),
  );

const unavailable = (what: string) => () => {
  throw new KitError(`There is no ${what} while one plugin runs on its own`);
};

export class Stage {
  readonly built: Built;
  readonly #options: StageOptions;
  readonly #items = new Map<string, Map<string, Item>>();
  readonly #givers = new Map<string, Map<string, string>>();
  readonly #keep: Map<string, Json>;
  #steps: string[] = [];
  #notes: string[] = [];
  #lines: string[] = [];
  #box!: Box;
  #ownBoxes: Boxes | undefined;

  constructor(options: StageOptions) {
    this.#options = options;
    this.built = options.built;
    this.#keep = options.keep ?? new Map();
  }

  async open(): Promise<this> {
    const { built, network, boxes, onLog } = this.#options;
    const own = (this.#ownBoxes = createBoxes({
      onHostCall: (call) => network.ask(call, this.#callbacks),
      onLog: (line) => onLog?.(line),
    }));
    this.#box = await (boxes ?? own).open({ plugin: built.manifest.id, code: built.code, sourceMap: built.map });
    return this;
  }

  get start(): {
    connection: { id: string; name: string };
    config: Record<string, Json>;
    settings: Record<string, Json>;
  } {
    const { plugin } = this.built;
    const fields = (plugin.connect?.fields ?? {}) as Record<string, FieldInfo>;
    const given = { ...defaultsOf(fields), ...this.#options.fields };
    return {
      connection: { id: CONNECTION, name: plugin.name },
      config: Object.fromEntries(Object.entries(given).filter(([key]) => fields[key]?.type !== 'secret')) as Record<
        string,
        Json
      >,
      settings: { ...defaultsOf((plugin.settings ?? {}) as Record<string, FieldInfo>), ...this.#options.settings },
    };
  }

  get usage() {
    return this.#box.usage();
  }

  call(
    path: string[],
    args: unknown[] = [],
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<unknown> {
    return this.#box.call(path, [this.start as Value, ...(args as Value[])], options);
  }

  openSession(signal: AbortSignal): Promise<Value> {
    return this.#box.call(['connect', 'session'], [this.start as Value], { signal, scope: { session: true } });
  }

  keptValue(key: string): Json | undefined {
    return this.#keep.get(key);
  }

  all(kind: string): Item[] {
    return [...(this.#items.get(kind)?.values() ?? [])];
  }

  one(kind: string, id: string): Item {
    const item = this.#find(kind, id);
    if (item) return item;
    const ids = this.all(kind).map((entry) => entry.id);
    throw new KitError(
      `There is no ${kind} "${id}"`,
      ids.length > 0 ? `There are ${ids.slice(0, 12).join(', ')}` : 'Collect first',
    );
  }

  async test(): Promise<{ name?: string; version?: string; about?: string; same?: string }> {
    return ((await this.call(['connect', 'test'])) ?? {}) as {
      name?: string;
      version?: string;
      about?: string;
      same?: string;
    };
  }

  async collect(id: string): Promise<Collection> {
    const collector = this.built.plugin.collect?.[id];
    if (!collector) {
      throw new KitError(
        `There is no collector "${id}"`,
        `There are ${Object.keys(this.built.plugin.collect ?? {}).join(', ')}`,
      );
    }
    const startedAt = performance.now();
    try {
      const collected = (await this.call(['collect', id, 'run'])) as Record<string, unknown> | undefined;
      return this.#take(id, collected ?? {}, performance.now() - startedAt, collector.details ?? false);
    } catch (error) {
      return { collector: id, took: performance.now() - startedAt, items: {}, problems: [], error };
    }
  }

  async collectAll(): Promise<Collection[]> {
    const collectors = Object.entries(this.built.plugin.collect ?? {});
    const ids = (details: boolean) =>
      collectors.filter(([, collector]) => (collector.details ?? false) === details).map(([id]) => id);
    const full = await Promise.all(ids(false).map((id) => this.collect(id)));
    return [...full, ...(await Promise.all(ids(true).map((id) => this.collect(id))))];
  }

  watch(signal: AbortSignal): Promise<unknown> {
    return this.call(['watch'], [], { signal, timeoutMs: 2 ** 31 - 1 });
  }

  async act(id: string, target?: string, input: Record<string, unknown> = {}): Promise<Done> {
    const action = this.built.plugin.actions?.[id];
    if (!action) {
      throw new KitError(
        `There is no action "${id}"`,
        `There are ${Object.keys(this.built.plugin.actions ?? {}).join(', ')}`,
      );
    }
    const item = this.#targetOf(id, kindsOf(action), target);
    this.#steps = [];
    this.#notes = [];
    this.#lines = [];
    const timeoutMs = action.timeout === undefined ? undefined : milliseconds(action.timeout);
    const result = await this.call(
      ['actions', id, 'run'],
      [{ item, input }],
      timeoutMs === undefined ? {} : { timeoutMs },
    );
    return { result, steps: this.#steps, notes: this.#notes, lines: this.#lines };
  }

  ask(id: string, target?: string, input: Record<string, unknown> = {}): Promise<unknown> {
    const question = this.built.plugin.questions?.[id];
    if (!question) {
      throw new KitError(
        `There is no question "${id}"`,
        `There are ${Object.keys(this.built.plugin.questions ?? {}).join(', ')}`,
      );
    }
    const item =
      question.on === undefined || target === undefined ? undefined : this.one(this.#kindOf(question.on).id, target);
    return this.call(['questions', id, 'run'], [{ item, input }]);
  }

  async *logs(kind: string, id: string, query: LogQuery = {}, signal?: AbortSignal): AsyncGenerator<LogLine> {
    const lines = (await this.call(['logs', 'read'], [{ item: this.one(kind, id), query }], {
      ...(signal ? { signal } : {}),
      timeoutMs: 2 ** 31 - 1,
    })) as AsyncIterable<LogLine> | LogLine[];
    yield* lines;
  }

  async close(): Promise<void> {
    this.#box?.close();
    await this.#ownBoxes?.close();
    await this.#options.network.close();
  }

  #targetOf(action: string, kinds: string[], target: string | undefined): Item | undefined {
    if (kinds.length === 0) return undefined;
    const names = kinds.join(' or ');
    if (target === undefined) throw new KitError(`"${action}" needs the id of a ${names}`);
    const [first = '', ...rest] = target.split(':');
    const named = rest.length > 0 && kinds.includes(first);
    const id = named ? rest.join(':') : target;
    const found = (named ? [first] : kinds).flatMap((key) => this.#find(this.#kindOf(key).id, id) ?? []);
    if (found.length > 1) {
      throw new KitError(`"${id}" is a ${names}`, `Write ${kinds.map((key) => `${key}:${id}`).join(' or ')}`);
    }
    return found[0] ?? this.one(this.#kindOf(named ? first : kinds[0]!).id, id);
  }

  #find(kind: string, id: string): Item | undefined {
    return this.#items.get(kind)?.get(id) ?? this.all(kind).find(({ name }) => name === id);
  }

  #kindOf(key: string): Kind {
    const kind = this.built.plugin.provides?.[key];
    if (!kind) throw new KitError(`"${key}" is not in provides of ${this.built.plugin.id}`);
    return kind;
  }

  #take(collector: string, collected: Record<string, unknown>, took: number, details: boolean): Collection {
    const provides = this.built.plugin.provides ?? {};
    const problems: Problem[] = [];
    const items: Drafts = {};
    for (const [key, value] of Object.entries(collected)) {
      const kind = provides[key];
      const list = asList(value);
      items[key] = list;
      if (!kind) problems.push({ level: 'error', where: key, text: `"${key}" is not in provides` });
      else {
        problems.push(...checkItems(kind, list, { details }));
        this.#store(kind, list, details, collector);
      }
    }
    return { collector, took, items, problems };
  }

  #store(kind: Kind, list: Record<string, unknown>[], details: boolean, collector: string): void {
    const before = this.#items.get(kind.id) ?? new Map<string, Item>();
    const givers = this.#givers.get(kind.id) ?? new Map<string, string>();
    const isOfOther = ([id]: [string, Item]) => collector !== 'watch' && givers.get(id) !== collector;
    const after = details ? before : new Map([...before].filter(isOfOther));
    for (const draft of list) {
      const id = String(draft.id);
      const known = before.get(id);
      if (details && !known) continue;
      const from = [{ plugin: this.built.manifest.id, connection: CONNECTION, id }];
      if (!details) givers.set(id, collector);
      after.set(id, { ...(details ? known : {}), ...draft, kind: kind.id, from, seen: Date.now() } as unknown as Item);
    }
    this.#items.set(kind.id, after);
    this.#givers.set(kind.id, givers);
  }

  #callbacks: Callbacks = {
    items: async (kind, { app, machine }) =>
      [...this.all(kind), ...((this.#options.seen?.[kind] ?? []) as Item[])].filter(
        (item) => (app === undefined || item.app === app) && (machine === undefined || item.machine === machine),
      ) as unknown as Json[],
    publish: (items) => this.#options.onPublish?.(this.#take('watch', items, 0, false)),
    refresh: (collector) => this.#options.onRefresh?.(collector),
    keep: {
      get: async (key) => this.#keep.get(key),
      set: async (key, value) => void this.#keep.set(key, value),
      delete: async (key) => void this.#keep.delete(key),
    },
    git: { tree: unavailable('git plugin'), read: unavailable('git plugin') },
    step: (text, done) => {
      this.#steps.push(text);
      this.#options.onStep?.(text, done);
    },
    note: (text) => void this.#notes.push(text),
    print: (text) => {
      this.#lines.push(...text.split('\n').filter(Boolean));
      this.#options.onPrint?.(text);
    },
    act: async (action, target, input) => (await this.act(action, target, input)).result as Json,
    run: async (target, command, options) =>
      (this.#options.run ?? unavailable('other machine'))(target, command, options),
    stream: unavailable('other machine'),
    read: unavailable('other machine'),
    write: unavailable('other machine'),
  };
}

export const openStage = (options: StageOptions): Promise<Stage> => new Stage(options).open();
