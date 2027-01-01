import { fileURLToPath } from 'node:url';
import type { Json, LogLine, LogQuery } from '@labstead/sdk';
import { markSecret } from '@labstead/sdk/runtime';
import { type BuiltFolder, createBuilder } from '../build/index.ts';
import type { Done, Drafts, Stage, StageOptions } from '../stage/stage.ts';
import { openStage } from '../stage/stage.ts';
import { type Answers, PlayedNetwork, type Sent } from './answers.ts';

export { type Answers, chunks, fault, reply, type Sent, series, talk } from './answers.ts';
export { fixture } from './fixture.ts';

export interface PluginOptions {
  answers?: Answers;
  fields?: Record<string, string>;
  settings?: Record<string, Json>;
  keep?: Record<string, Json>;
  seen?: Record<string, object[]>;
  run?: StageOptions['run'];
  helpers?: Record<string, (...args: never[]) => unknown>;
}

const builds = new Map<string, Promise<BuiltFolder>>();

async function build(path: string): Promise<BuiltFolder> {
  const builder = createBuilder();
  try {
    return await builder.build(path);
  } finally {
    await builder.close();
  }
}

export class TestPlugin {
  readonly stage: Stage;
  readonly logs: string[];
  readonly published: Drafts[];
  readonly printed: string[];
  readonly #network: PlayedNetwork;

  constructor(stage: Stage, network: PlayedNetwork, logs: string[], published: Drafts[], printed: string[]) {
    this.stage = stage;
    this.#network = network;
    this.logs = logs;
    this.published = published;
    this.printed = printed;
  }

  get sent(): Sent[] {
    return this.#network.sent;
  }
  get changes(): Sent[] {
    return this.sent.filter(({ method }) => method !== undefined && method !== 'GET' && method !== 'HEAD');
  }

  answer(key: string, value: unknown): void {
    this.#network.set(key, value);
  }
  break(how: Parameters<PlayedNetwork['break']>[0]): void {
    this.#network.break(how);
  }

  test() {
    return this.stage.test();
  }

  async collect(...ids: string[]): Promise<Record<string, any[]>> {
    const list =
      ids.length > 0 ? await Promise.all(ids.map((id) => this.stage.collect(id))) : await this.stage.collectAll();
    for (const { error, problems } of list) {
      if (error !== undefined) throw error;
      const wrong = problems.map(({ where, text }) => `${where}: ${text}`);
      if (wrong.length > 0) throw new Error(`The items do not fit their kind\n${wrong.join('\n')}`);
    }
    const keys = new Set(list.flatMap(({ items }) => Object.keys(items)));
    return Object.fromEntries(
      [...keys].map((key) => [key, this.stage.all(this.stage.built.plugin.provides?.[key]?.id ?? key)]),
    );
  }

  act(id: string, target?: string, input?: Record<string, unknown>): Promise<Done> {
    return this.stage.act(id, target, input);
  }
  ask(id: string, target?: string, input?: Record<string, unknown>): Promise<any> {
    return this.stage.ask(id, target, input);
  }
  call(path: string, ...args: unknown[]): Promise<any> {
    return this.stage.call(path.split('.'), args);
  }

  async lines(kind: string, id: string, query?: LogQuery): Promise<LogLine[]> {
    const lines: LogLine[] = [];
    for await (const line of this.stage.logs(kind, id, query)) lines.push(line);
    return lines;
  }

  close(): Promise<void> {
    return this.stage.close();
  }
  [Symbol.asyncDispose](): Promise<void> {
    return this.close();
  }
}

export async function openPlugin(path: string | URL, options: PluginOptions = {}): Promise<TestPlugin> {
  const { answers = {}, helpers, keep, ...rest } = options;
  const folder = path instanceof URL ? fileURLToPath(path) : path;
  const building = builds.get(folder) ?? build(folder);
  builds.set(folder, building);
  const { plugin } = await building;
  const isLeftOut = (name: string) => plugin.connect?.fields?.[name]?.optional && !options.fields?.[name];
  const secretSize = (name: string) => (isLeftOut(name) ? 0 : markSecret(name).length);
  const network = new PlayedNetwork(answers, { secretSize, ...helpers });
  const logs: string[] = [];
  const published: Drafts[] = [];
  const printed: string[] = [];
  const stage = await openStage({
    ...rest,
    built: await building,
    network,
    ...(keep ? { keep: new Map(Object.entries(keep)) } : {}),
    onLog: ({ text }) => logs.push(text),
    onPublish: ({ items }) => published.push(items),
    onPrint: (text) => printed.push(...text.split('\n').filter(Boolean)),
  });
  return new TestPlugin(stage, network, logs, published, printed);
}
