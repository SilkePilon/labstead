import type { Field, FieldInfo, Fields, Values } from './fields.ts';
import type { Json } from './json.ts';
import type { ActionInfo, Item, Kind, Watchdog } from './kind.ts';
import type { Ability, Collected, Lab, LogLine, RunChunk, RunOptions, Shell } from './lab.ts';
import type { ActionPermission, Rule } from './permissions.ts';
import type { Recipe } from './recipe.ts';

export const pluginGroups = [
  'Cluster',
  'Machines',
  'Storage',
  'Metrics',
  'Media',
  'Network',
  'Home',
  'Code',
  'Files',
  'Security',
  'Databases',
  'Notifications',
  'Assistant',
  'Other',
] as const;
export type PluginGroup = (typeof pluginGroups)[number];

export type Every = `${number}${'s' | 'm' | 'h' | 'd'}`;

export interface Unlock {
  field: string;
  env?: string;
  file?: string;
  run?: string;
  makes?: string;
  pattern?: string;
  value?: string;
}
export interface RepoPlace {
  match: string;
  address?: string;
}
export interface Finds {
  name?: string;
  logo?: string;
  images?: string[];
  charts?: string[];
  port?: number;
  ports?: number[];
  path?: string;
  https?: boolean;
  probe?: { path: string; status?: number[]; header?: string; contains?: string };
  names?: string[];
  mdns?: string[];
  sockets?: string[];
  inCluster?: boolean;
  git?: (string | RepoPlace)[];
  sees?: string;
  unlock?: Unlock[];
}

export type Lack = 'missing' | 'denied' | 'closed' | 'rootless' | 'selinux' | 'userns' | 'role' | 'address';
export interface HelpStep {
  text: string;
  copy?: string;
}
export interface Help {
  text: string;
  steps: HelpStep[];
}
export interface PlatformInfo {
  order?: number;
  help: Partial<Record<Lack, Help>>;
}

export interface Guide {
  get: string;
  steps: string[];
  access: string;
  why?: string;
  wide?: boolean;
  commands?: { label: string; text: string; what?: string }[];
  open?: { label: string; path?: string; url?: string };
  docs: string;
}
export type ConnectField = Field<string, unknown> & { type: 'text' | 'address' | 'secret' | 'choice' };
export type ConnectFields = Record<string, ConnectField>;
export type Via = 'http' | 'docker' | 'kubernetes' | 'ssh' | 'mqtt' | 'snmp' | 'none';

export type SecretNames<F extends ConnectFields> = {
  [K in keyof F]: F[K]['type'] extends 'secret' ? K : never;
}[keyof F] &
  string;
export type ConfigOf<F extends ConnectFields> = Values<Omit<F, SecretNames<F>>>;
export type LabOf<F extends ConnectFields, S extends Fields> = Lab<ConfigOf<F>, SecretNames<F>, Values<S>>;

export interface SignIn {
  url: string;
  token: string;
  client: string;
  scopes: string[];
  device?: string;
}
export interface PinSignIn {
  pin: string;
  check: string;
  link: string;
  token: string;
  headers?: Record<string, string>;
}
export interface Tested {
  name?: string;
  version?: string;
  about?: string;
  cannot?: string[];
  same?: string;
}
export interface Connect<F extends ConnectFields, L> {
  via?: Via;
  fields?: F;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  basic?: { user: string; password: string };
  cookies?: boolean;
  signIn?: SignIn | PinSignIn;
  guide?: Guide;
  optional?: boolean;
  session?: (lab: L) => Promise<{ headers?: Record<string, string>; query?: Record<string, string>; ttl?: string }>;
  test: (lab: L) => Promise<Tested | void>;
}

export interface Collector<P extends Record<string, Kind>, L> {
  every: Every;
  setting?: string;
  details?: boolean;
  gives?: (keyof P & string)[];
  run: (lab: L) => Promise<Collected<P> | void>;
}

type ActionsOf<K> = K extends { actions?: infer A } ? NonNullable<A> : {};
type InputOf<A> = A extends { input: infer I extends Fields } ? Values<I> : Record<never, never>;
interface ActionParts extends Omit<Partial<ActionInfo>, 'input'> {
  rule?: Rule;
  when?: Record<string, Json[]>;
  timeout?: Every;
}
type Run<L, Target, Input> = (lab: L, args: { item: Target; input: Input }) => Promise<Json | void>;
type Keys<P, On> = unknown extends On ? never : (On extends readonly (infer Key)[] ? Key : On) & keyof P;
type Unusual<P, Name, Key extends keyof P> = {
  [K in Key]: Name extends keyof ActionsOf<P[K]> ? never : K;
}[Key];
type IsUsual<P, Name, Key extends keyof P> = [Key] extends [never]
  ? false
  : [Unusual<P, Name, Key>] extends [never]
    ? true
    : false;
type UsualInput<P, Name, Key extends keyof P> = {
  [K in Key]: Name extends keyof ActionsOf<P[K]> ? InputOf<ActionsOf<P[K]>[Name]> : never;
}[Key];
type TargetOf<P extends Record<string, Kind>, Key extends keyof P> = [Key] extends [never]
  ? undefined
  : { [K in Key]: Item<P[K]> }[Key];
type KnownOn<P, On> = unknown extends On
  ? unknown
  : On extends undefined | keyof P | readonly (keyof P)[]
    ? unknown
    : { on: keyof P | readonly (keyof P)[] };

export interface UsualAction<L, Target, Input> {
  input?: undefined;
  run: Run<L, Target, Input>;
}
export interface OwnAction<L, Target> {
  name: string;
  permission: ActionPermission;
  input?: Fields;
  run: Run<L, Target, any>;
}
type ActionBody<P extends Record<string, Kind>, L, Name, On> = (IsUsual<P, Name, Keys<P, On>> extends true
  ? UsualAction<L, TargetOf<P, Keys<P, On>>, UsualInput<P, Name, Keys<P, On>>>
  : OwnAction<L, TargetOf<P, Keys<P, On>>>) &
  KnownOn<P, On>;
export type ActionFor<P extends Record<string, Kind>, L, Name, On> = { on?: On } & ActionParts &
  ActionBody<P, L, Name, NoInfer<On>>;
export interface Action<L = any> extends ActionParts {
  on?: string | readonly string[];
  input?: Fields;
  run: Run<L, any, any>;
}

export interface Question<L = Lab> {
  what: string;
  on?: string;
  input?: Fields;
  output: Fields;
  list?: boolean;
  cache?: Every;
  run: (lab: L, args: { item?: Item; input: any }) => Promise<Json>;
}

export interface LogQuery {
  since?: number;
  until?: number;
  lines?: number;
  search?: string;
  follow?: boolean;
}
export interface Logs<L> {
  on: string[];
  all?: boolean;
  read: (lab: L, args: { item: Item; query: LogQuery }) => AsyncIterable<LogLine> | Promise<LogLine[]>;
}
export interface Terminal<L> {
  on: string[];
  open: (lab: L, args: { item: Item; cols: number; rows: number }) => Promise<Shell>;
}
export interface Runner<L> {
  on: string[];
  run: (lab: L, args: { item: Item; command: string; options: RunOptions }) => AsyncIterable<RunChunk>;
}
export interface Beside<L> {
  on: string[];
  start: (lab: L, args: { item: Item; name: string; image: string }) => Promise<{ host: string }>;
  run: (lab: L, args: { item: Item; name: string; command: string; options: RunOptions }) => AsyncIterable<RunChunk>;
  stop: (lab: L, args: { item: Item; name: string }) => Promise<void>;
}
export interface Files<L> {
  on: string[];
  read: (lab: L, args: { item: Item; path: string }) => Promise<Uint8Array>;
  write?: (lab: L, args: { item: Item; path: string; data: Uint8Array }) => Promise<void>;
}

export interface Inside {
  variables?: Record<string, string>;
  labels?: Record<string, string>;
}
export interface Inspect<L> {
  on: string[];
  read: (lab: L, args: { item: Item }) => Promise<Inside>;
}

export type Restart = 'always' | 'failure' | 'never';
export type Reach = 'public' | 'private' | 'local';
export interface Variable {
  name: string;
  value?: string;
  secret?: string;
}
export interface Setup {
  image?: string;
  chart?: string;
  memory?: number | null;
  reserved?: number | null;
  cpu?: number | null;
  wait?: number | null;
  replicas?: number;
  restart?: Restart;
  reach?: Reach;
  machines?: string[];
  storage?: { id: string; name: string; path: string; size?: number; grows?: boolean }[];
  variables?: Variable[];
}
export interface SetupAnswer {
  setup: Setup;
  locks?: Partial<Record<keyof Setup, string>>;
  machineLocks?: Record<string, string>;
  restarts?: (keyof Setup)[];
  file?: { path: string; repo?: string; line?: number };
}
export interface Change {
  path: string;
  before: string;
  after: string;
  repo?: string;
  branch?: string;
}
export interface SetupFile {
  path: string;
  text: string;
  repo?: string;
  branch?: string;
  writes: boolean;
}
export interface SetupFault {
  path: string;
  line?: number;
  text: string;
}
export interface Setups<L> {
  on: string[];
  read: (lab: L, args: { item: Item }) => Promise<SetupAnswer>;
  plan: (lab: L, args: { item: Item; change: Partial<Setup> }) => Promise<{ files: Change[] }>;
  apply: (lab: L, args: { item: Item; change: Partial<Setup>; files: Change[] }) => Promise<void>;
  after?: (lab: L, args: { item: Item; files: Change[] }) => Promise<void>;
  reveal?: (lab: L, args: { item: Item; name: string }) => Promise<string>;
  files?: (lab: L, args: { item: Item }) => Promise<SetupFile[]>;
  check?: (lab: L, args: { item: Item; files: Change[] }) => Promise<SetupFault[]>;
}
export interface AppPlan {
  id: string;
  name: string;
  services: {
    name: string;
    image: string;
    ports?: { inside: number; outside?: number; protocol?: 'tcp' | 'udp'; web?: boolean; inner?: boolean }[];
    volumes?: { name: string; path: string; size?: string; host?: string; readOnly?: boolean }[];
    variables?: Variable[];
    memory?: number;
    health?: { command?: string; path?: string; port?: number };
    needs?: string[];
    devices?: string[];
    user?: string;
    owner?: string;
    command?: string[];
    capabilities?: string[];
    sharedMemory?: number;
    network?: 'host';
  }[];
}
export interface Installer<L> {
  on: string[];
  plan: (lab: L, args: { machine?: Item; app: AppPlan }) => Promise<{ files: Change[]; warnings: string[] }>;
  install: (lab: L, args: { machine?: Item; app: AppPlan; files: Change[] }) => Promise<void>;
  remove?: (lab: L, args: { item: Item; data: boolean }) => Promise<void>;
  planRemove?: (lab: L, args: { item: Item; data: boolean }) => Promise<{ files: Change[]; warnings: string[] }>;
}

export interface Updates<L> {
  on: string[];
  install: (lab: L, args: { update: Item; item?: Item }) => Promise<void>;
  undo?: (lab: L, args: { update: Item; item?: Item }) => Promise<void>;
}
export interface History<L> {
  on: string[];
  read: (
    lab: L,
    args: { item: Item; field: string; from: number; to: number; step: number },
  ) => Promise<[time: number, value: number][]>;
}
export interface MessagePart {
  id?: string;
  title: string;
  text: string;
  tone: 'ok' | 'look' | 'bad';
  link?: string;
}
export interface Message {
  id?: string;
  title: string;
  text: string;
  tone: 'ok' | 'look' | 'bad';
  link?: string;
  urgent?: boolean;
  actions?: { label: string; link: string }[];
  parts?: MessagePart[];
}
export interface Notifier<L> {
  send: (lab: L, message: Message) => Promise<void>;
}
export interface GitRepo {
  repo: string;
  branch: string;
  link: string;
  writes: boolean;
  sure: boolean;
}
export interface GitFile {
  path: string;
  size: number;
  id?: string;
}
export interface GitWrite {
  path: string;
  before?: string | null;
  text: string | null;
}
export type GitWritten = { id: string; link?: string } | { refused: 'changed' | 'protected'; why?: string };
export interface GitAuthor {
  name: string;
  email: string;
}
export interface GitCommit {
  id: string;
  time: number;
  title: string;
  author?: string;
  automatic?: boolean;
  parent?: string;
  link?: string;
}
export interface GitPull {
  id: string;
  title: string;
  link: string;
  state: 'open' | 'merged' | 'closed';
  branch: string;
  into: string;
  commit?: string;
  checks?: 'running' | 'passed' | 'failed';
  merges: 'yes' | 'unknown' | 'conflict' | 'blocked';
  why?: string;
}
export type PullName = 'pull request' | 'merge request';
export interface GitPulls<L> {
  name?: PullName;
  propose: (
    lab: L,
    args: { repo: string; branch: string; into: string; title: string; text: string },
  ) => Promise<{ id: string; link: string }>;
  pull: (lab: L, args: { repo: string; id: string }) => Promise<GitPull>;
  merge: (lab: L, args: { repo: string; id: string }) => Promise<{ commit: string }>;
  close: (lab: L, args: { repo: string; id: string }) => Promise<void>;
}
export interface GitHost<L> {
  on: string[];
  find: (lab: L, args: { address: string }) => Promise<GitRepo | null>;
  tree: (lab: L, args: { repo: string; ref?: string; path?: string }) => Promise<GitFile[]>;
  read: (lab: L, args: { repo: string; path: string; ref?: string }) => Promise<string>;
  commits: (
    lab: L,
    args: { repo: string; ref?: string; path?: string; since?: number; limit?: number },
  ) => Promise<GitCommit[]>;
  diff: (lab: L, args: { repo: string; commit: string }) => Promise<string>;
  commit: (
    lab: L,
    args: { repo: string; branch: string; from?: string; message: string; files: GitWrite[]; author?: GitAuthor },
  ) => Promise<GitWritten>;
  pulls?: GitPulls<L>;
  folders?: string[];
}
export interface Metrics<L> {
  query: (
    lab: L,
    args: { query: string; from: number; to: number; step: number },
  ) => Promise<{ name: string; labels: Record<string, string>; points: [time: number, value: number][] }[]>;
}
export interface AssistantModel {
  id: string;
  name: string;
  for: 'chat' | 'fast';
  price?: { input: number; output: number; cached?: number; estimate?: boolean };
}
export type RequestPart = string | number | boolean | null | { [name: string]: RequestPart };
export interface AssistantApi<L = any> {
  api: 'anthropic' | 'openai' | 'google' | 'openai-compatible';
  models: AssistantModel[] | 'list';
  paid?: boolean;
  effort?: 'none' | 'low' | 'medium';
  address?: string;
  thinking?: 'reasoning_content' | 'reasoning' | 'chunks' | 'none';
  body?: Record<string, RequestPart>;
  list?: (lab: L) => Promise<AssistantModel[] | undefined>;
}
export interface Importer<L> {
  what: string;
  read: (lab: L, args: { files?: Record<string, string> }) => Promise<Imported>;
}
export interface ImportedLink {
  name: string;
  address: string;
  logo?: string;
  group?: string;
  about?: string;
  inner?: string;
  container?: string;
}
export interface ImportedConnection {
  plugin: string;
  name?: string;
  fields: Record<string, string>;
}
export interface ImportedCheck {
  name: string;
  target: string;
  every?: number;
  type?: 'http' | 'tcp' | 'ping' | 'dns' | 'container';
  paused?: boolean;
  statuses?: string[];
  contains?: string;
  container?: string;
}
export interface ImportedRule {
  container: string;
  how?: 'auto' | 'manual' | 'off';
  pin?: boolean;
}
export interface Imported {
  links?: ImportedLink[];
  connections?: ImportedConnection[];
  checks?: ImportedCheck[];
  pages?: { name: string; icon?: string; items: string[] }[];
  rules?: ImportedRule[];
  skipped?: string[];
}

export interface Received {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  text: string;
}
export interface Reply {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
}
export interface Receiver<L> {
  what: string;
  wait?: Every;
  handle: (lab: L, request: Received) => Promise<Reply | void>;
}

export interface Page {
  name: string;
  icon: string;
  first?: string;
  large?: string;
  more?: string;
}
export interface PluginWidget extends Recipe {
  id: string;
  what: string;
}

export interface PluginInput<
  P extends Record<string, Kind>,
  F extends ConnectFields,
  S extends Fields,
  L = LabOf<F, S>,
> {
  id: string;
  name: string;
  version?: string;
  what: string;
  about: string;
  group: PluginGroup;
  logo?: string;
  icon?: string;
  needs?: string;
  standard?: boolean;
  popular?: number;
  uses?: string;
  sees?: Kind[];
  reach?: string[];
  finds?: Finds | Finds[];
  platform?: PlatformInfo;
  connect?: Connect<F, L>;
  settings?: S;
  provides?: P;
  rank?: Partial<Record<keyof P & string, number>>;
  collect?: Record<string, Collector<P, L>>;
  watch?: (lab: L) => Promise<void>;
  actions?: Record<string, Action<L>>;
  questions?: Record<string, Question<L>>;
  alerts?: Record<string, Watchdog & { on: keyof P & string }>;
  widgets?: PluginWidget[];
  pages?: Page[];
  logs?: Logs<L>;
  terminal?: Terminal<L>;
  runner?: Runner<L>;
  files?: Files<L>;
  inspect?: Inspect<L>;
  beside?: Beside<L>;
  setup?: Setups<L>;
  installer?: Installer<L>;
  updates?: Updates<L>;
  history?: History<L>;
  notifier?: Notifier<L>;
  git?: GitHost<L>;
  metrics?: Metrics<L>;
  assistant?: AssistantApi<L>;
  importer?: Importer<L>;
  receiver?: Receiver<L>;
}
export type Plugin = PluginInput<Record<string, Kind>, ConnectFields, Fields, any>;
export type { Ability, FieldInfo };

export const definePlugin = <
  const P extends Record<string, Kind> = {},
  const F extends ConnectFields = {},
  const S extends Fields = {},
  const On extends Record<string, unknown> = {},
>(
  plugin: Omit<PluginInput<P, F, S>, 'actions'> & {
    actions?: { [Id in keyof On]: ActionFor<NoInfer<P>, LabOf<NoInfer<F>, NoInfer<S>>, Id, On[Id]> };
  },
): PluginInput<P, F, S> => plugin as PluginInput<P, F, S>;
