import type { Duplex } from 'node:stream';
import type {
  Account,
  ActionEntry,
  AppFile,
  Board,
  Boot,
  CallInput,
  CallName,
  CallOutput,
  Collections,
  Connection,
  Documents,
  FileFault,
  Issue,
  LineLevel,
  LogEntry,
  Me,
  OwnCheck,
  PluginEntry,
  PluginState,
  SaveWay,
  Series,
  SeriesPoint,
  SeriesSums,
  Settings,
  SettingsPatch,
  SetupChange,
  Size,
  Task,
  TaskLine,
  TaskLog,
} from '@labstead/protocol';
import type {
  Ability,
  Change,
  Finds,
  GitFile,
  GitRepo,
  Item,
  Json,
  Kind,
  LogLine,
  LogQuery,
  Message,
  Permission,
  Plugin,
  PullName,
  Received,
  Reply,
  Rule,
  SetupFault,
  Shell,
  Source,
} from '@labstead/sdk';
import type { Hono } from 'hono';
import type { Config } from './config.ts';
import type { PictureKind } from './icons/image.ts';

export interface Log {
  debug(message: string, details?: Record<string, unknown>): void;
  info(message: string, details?: Record<string, unknown>): void;
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}

export interface Migration {
  id: string;
  sql: string;
}
export type Cell = string | number | bigint | Uint8Array | null;
export interface Db {
  migrate(migrations: Migration[]): void;
  run(sql: string, ...values: Cell[]): { changes: number };
  get<T>(sql: string, ...values: Cell[]): T | undefined;
  all<T>(sql: string, ...values: Cell[]): T[];
  batch<T>(work: () => T): T;
  close(): void;
}

export interface Sample {
  kind: string;
  id: string;
  field: string;
  value: number;
}
export interface Events {
  items: { kind: string; set: Item[]; gone: string[] };
  samples: { time: number; list: Sample[] };
  connection: { connection: Connection; gone?: boolean };
  plugin: { state: PluginState };
  settings: { settings: Settings; before: Settings };
  task: { task: Task };
  issue: { issue: Issue; fresh: boolean };
  log: { kind: string; id: string; lines: LogLine[] };
  access: { account: string; gone: boolean };
  change: { change: ChangeRecord };
}
export interface Bus {
  on<E extends keyof Events>(event: E, run: (data: Events[E]) => void): () => void;
  emit<E extends keyof Events>(event: E, data: Events[E]): void;
}

export interface Secrets {
  seal(text: string): string;
  open(sealed: string): string;
}
export interface FileRead {
  faults: FileFault[];
  changes: string[];
  apply(who: Who): Promise<void> | void;
}
export interface FileSection {
  key: string;
  write(): Json | undefined;
  read(value: Json | undefined, line: (...path: (string | number)[]) => number): FileRead;
}
export interface SettingsStore {
  get(): Settings;
  save(patch: SettingsPatch): Settings;
  section(section: FileSection): void;
}

export interface Who {
  me: Me;
  site: string;
  session?: string;
}
export interface Access {
  me(id: string): Me | null;
  rule(me: Me, permission: Permission, app?: string): Rule;
  sees(me: Me, item: Item): boolean;
  seesKind(me: Me, kind: string): boolean;
  check(me: Me, permission: Permission, app?: string): void;
  accounts(): Account[];
  system(name: string): Me;
  through(helper: string, person: Me): Me;
}
export interface Audit {
  add(entry: Omit<LogEntry, 'id' | 'time'>): void;
  read(options: { before?: number; who?: string; limit: number }): LogEntry[];
}

export interface Live {
  put<T extends keyof Collections & string>(topic: T, entries: Collections[T][], gone?: string[]): void;
  doc<T extends keyof Documents & string>(topic: T, doc: Documents[T]): void;
  source<T extends keyof Collections & string>(topic: T, read: (who: Who) => Collections[T][]): void;
  page<T extends keyof Documents & string>(topic: T, read: (who: Who) => Documents[T]): void;
  filter(topic: string, sees: (who: Who, entry: { id: string }) => boolean): void;
  shape<T extends keyof Collections & string>(
    topic: T,
    view: (who: Who, entry: Collections[T]) => Collections[T] | null,
  ): void;
  again(topic: string, account?: string): void;
  size(): number;
  read(topic: string, who: Who): unknown;
}
export interface PageMaker {
  list(): { id: string; name: string; icon: string; widgets: number; sizes: Size[] }[];
  make(ids: string[] | null): Board[];
}
export interface Boards {
  all(): Board[];
  put(board: Board): Board;
  sort(ids: string[]): void;
  maker(maker: PageMaker): void;
}
export type Handlers = {
  [N in CallName]?: (input: CallInput<N>, who: Who, signal: AbortSignal) => Promise<CallOutput<N>> | CallOutput<N>;
};
export interface Api {
  handle(handlers: Handlers): void;
  call<N extends CallName>(name: N, input: CallInput<N>, who: Who, signal?: AbortSignal): Promise<CallOutput<N>>;
  routes: Hono;
  who(request: Request): Promise<Who | null>;
  terminal(open: (who: Who, query: URLSearchParams) => Promise<Shell>): void;
}

export interface Drafted {
  plugin: string;
  connection: string;
  collector: string;
  details: boolean;
  final?: boolean;
  items: Record<string, Json[]>;
}
export interface Dress {
  logo?: string;
  over?: string | undefined;
  page?: string;
  name?: string;
  from?: string | undefined;
}
export interface Logos {
  ready(): Promise<void>;
  knows(name: string): boolean;
  keep(name: string, kind: PictureKind, bytes: Uint8Array): Promise<void>;
  forget(name: string): Promise<void>;
  answer(slug: string, signedIn: () => Promise<boolean>): Promise<Response>;
}
export interface Items {
  kinds(): Kind[];
  kind(id: string): Kind | undefined;
  learn(kinds: Kind[], owner: string): void;
  all<K extends Kind = Kind>(kind: K | string): Item<K>[];
  one<K extends Kind = Kind>(kind: K | string, id: string): Item<K> | undefined;
  apply(drafted: Drafted): { faults: string[] };
  drop(connection: string, collector?: string): void;
  find(kind: string, match: { address?: string; host?: string; source?: Source }): Item | undefined;
  bare(kind: string, id: string): { name: string; logo?: string; chosen?: string } | undefined;
  dress(kind: string, id: string, dress: Dress): void;
  rename(kind: string, id: string, names: { name?: string | null; logo?: string | null; hidden?: boolean }): void;
  join(kind: string, ids: string[]): void;
  split(kind: string, id: string): void;
  view(kind: string, id: string, connection: string): Item | undefined;
  answered(connection: string, kind: string): boolean;
  flush(): void;
}

export interface Actor {
  me: Me;
  task?: string;
  signal?: AbortSignal;
  step?(text: string, done?: number): void;
  note?(text: string): void;
}
export type Provider = 'notifier' | 'git' | 'metrics' | 'assistant' | 'importer' | 'installer';
export interface Loaded {
  entry: PluginEntry;
  plugin: Plugin;
}
export interface Plugins {
  catalog(): PluginEntry[];
  loaded(id: string): Loaded | undefined;
  states(): PluginState[];
  state(id: string): PluginState | undefined;
  chosen(id: string, right: string): Rule | undefined;
  connections(): Connection[];
  connection(id: string): Connection | undefined;
  secret(connection: string, field: string): string | undefined;
  providers(what: Provider): { plugin: string; connection: string }[];
  able(kind: string, id: string, ability: Ability): Source | undefined;
  call<T = Json>(
    connection: string,
    path: string[],
    args: Json,
    actor: Actor,
    options?: { timeoutMs?: number },
  ): Promise<T>;
  stream<T = Json>(connection: string, path: string[], args: Json, actor: Actor): AsyncIterable<T>;
  shell(connection: string, path: string[], args: Json, actor: Actor): Promise<Shell>;
  connect(input: {
    id?: string;
    plugin: string;
    name?: string;
    fields: Record<string, string>;
    more?: Record<string, string>;
    app?: string | null;
    machine?: string | null;
    from: Connection['from'];
  }): Promise<Connection>;
  turn(id: string, on: boolean): Promise<void>;
  open(place: { host: string; port: number }, app: string | undefined, signal: AbortSignal): Promise<Duplex>;
  refresh(connection: string, options?: { collector?: string; kind?: string; final?: boolean }): void;
  complain(connection: string, fault: string | null): void;
  receive(token: string, request: Received, signal?: AbortSignal): Promise<Reply>;
  finds(): { plugin: string; finds: Finds[] }[];
  unlock(input: {
    plugin: string;
    app: string;
    fields?: Record<string, string>;
    name?: string;
    by: Me;
  }): Promise<Connection>;
}

export interface Tasks {
  start(input: {
    what: string;
    kind: Task['kind'];
    by: Me;
    on?: Task['on'];
    action?: string;
    plugin?: string;
    input?: Record<string, unknown>;
    approval?: boolean;
    permission?: Permission;
    timeoutMs?: number;
    log?: { id: string; about: NonNullable<Task['on']>[] };
    run: (task: {
      id: string;
      signal: AbortSignal;
      step(text: string, done?: number): void;
      note(text: string): void;
    }) => Promise<unknown>;
  }): Task;
  print(task: string, text: string, level?: LineLevel): void;
  part(task: string, name: string): void;
  log(id: string): TaskLog | undefined;
  lastLines(id: string, count: number): TaskLine[];
  seesLog(me: Me, id: string): boolean;
  fill(id: string, about: NonNullable<Task['on']>, lines: { time: number; part: string; text: string }[]): TaskLog;
  get(id: string): Task | undefined;
  list(): Task[];
  wait(id: string): Promise<Task>;
  act(
    input: { action: string; kind?: string; id?: string; input: Record<string, unknown>; approval?: boolean },
    who: Who,
  ): Promise<Task>;
  ask(input: { question: string; kind?: string; id?: string; input: Record<string, unknown> }, who: Who): Promise<Json>;
  offer(actions: OwnAction[]): void;
  offers(): ActionEntry[];
}
export interface OwnAction {
  on: string;
  id: string;
  rule?: Rule;
  when?: Record<string, Json[]>;
  run(input: { item: Item; input: Record<string, Json> }, actor: Actor): Promise<unknown> | unknown;
}

export interface SeriesId {
  kind: string;
  id: string;
  field: string;
}
export interface SeriesStore {
  add(time: number, samples: Sample[]): void;
  read(of: SeriesId[], from: number, to: number, points: number): Promise<Series[]>;
  last(
    kind: string,
    id: string,
    field: string,
    from: number,
  ): { min: number; max: number; mean: number; count: number } | null;
  peak(kind: string, id: string, field: string, days: number): number | null;
  query(query: string, from: number, to: number, points: number): Promise<{ name: string; points: SeriesPoint[] }[]>;
  count(of: SeriesId, add: number, time?: number): void;
  sums(of: SeriesId[], from: number, to: number, by: 'hour' | 'day'): SeriesSums[];
  flush(): void;
}
export interface Alerts {
  raise(issue: Omit<Issue, 'since' | 'ended' | 'muted'> & { since?: number }): void;
  clear(rule: string, on?: string): void;
  open(): Issue[];
  past(filter: { since: number; kind?: string; on?: string; app?: string; limit?: number }): Issue[];
  send(message: Message & { rule?: string }): Promise<void>;
  pushKey?(): string | null;
}
export interface Logs {
  read(kind: string, id: string, query: LogQuery, actor: Actor): AsyncIterable<LogLine>;
  ignore(id: string, ignored: boolean): void;
}
export interface Checks {
  list(): OwnCheck[];
  save(check: { id?: string; name: string; target: string; every?: number; paused?: boolean }): OwnCheck;
  remove(id: string): void;
  pause(id: string, paused: boolean): void;
  run(id: string): Promise<void>;
}

export interface Repos {
  find(address: string): Promise<(GitRepo & { connection: string; pulls: PullName | null; folders: string[] }) | null>;
  tree(address: string, options?: { ref?: string; path?: string }): Promise<GitFile[]>;
  read(address: string, path: string, ref?: string): Promise<string>;
}
export type ChangeType = 'update' | 'settings' | 'install' | 'remove' | 'undo' | 'other';
export interface ChangeEdit {
  kind?: 'app' | 'part';
  id: string;
  change: SetupChange & { chart?: string };
}
export interface ChangeOrder {
  title: string;
  type: ChangeType;
  text?: string;
  edits?: ChangeEdit[];
  app?: string;
  files?: Change[];
  way?: SaveWay;
  merge?: boolean;
}
export interface ChangePlan {
  way: SaveWay;
  pulls?: PullName | null;
  files: Change[];
  faults: SetupFault[];
  restarts: boolean;
  down: number | null;
}
export type ChangeStage = 'write' | 'sync' | 'start';
export interface ChangePull {
  id: string;
  link: string;
  name?: PullName;
  checks?: 'running' | 'passed' | 'failed';
  blocked?: string;
}
export interface ChangeRecord {
  id: string;
  title: string;
  type: ChangeType;
  apps: string[];
  edits: ChangeEdit[];
  files: Change[];
  by: { id: string; name: string; kind: string };
  way: SaveWay;
  state: 'writing' | 'open' | 'merging' | 'syncing' | 'starting' | 'done' | 'failed' | 'closed';
  repo?: string;
  branch?: string;
  commit?: string;
  link?: string;
  pull?: ChangePull;
  task?: string;
  undoes?: string;
  undone?: number;
  fault?: string;
  down: number | null;
  started: number;
  ended: number | null;
}
export interface ChangeRun {
  me: Me;
  task?: string;
  signal?: AbortSignal;
  step?(text: string, done?: number): void;
  stage?(stage: ChangeStage, state: 'busy' | 'done'): void;
}
export interface Changes {
  files(app: string, me: Me): Promise<AppFile[]>;
  plan(order: ChangeOrder, me: Me): Promise<ChangePlan>;
  run(order: ChangeOrder, run: ChangeRun): Promise<ChangeRecord>;
  start(order: ChangeOrder, me: Me): Task;
  merge(id: string, run: ChangeRun): Promise<ChangeRecord>;
  close(id: string, me: Me): Promise<void>;
  undo(id: string, run: ChangeRun): Promise<ChangeRecord>;
  get(id: string): ChangeRecord | undefined;
  list(filter?: { app?: string; since?: number; open?: boolean }): ChangeRecord[];
}

export interface Core {
  config: Config;
  log(scope: string): Log;
  db: Db;
  bus: Bus;
  secrets: Secrets;
  settings: SettingsStore;
  access: Access;
  audit: Audit;
  live: Live;
  logos: Logos;
  api: Api;
  boards: Boards;
  items: Items;
  plugins: Plugins;
  tasks: Tasks;
  series: SeriesStore;
  alerts: Alerts;
  logs: Logs;
  checks: Checks;
  repos: Repos;
  changes: Changes;
  boot(request: Request): Promise<Boot>;
}
export type Part<Name extends keyof Core> = (core: Core) => Core[Name];
export interface Module {
  name: string;
  start?(core: Core): Promise<void> | void;
  stop?(core: Core): Promise<void> | void;
}
