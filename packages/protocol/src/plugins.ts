import type { HelpStep, Lack, Rule, Tone } from '@labstead/sdk';
import type { PluginEntry } from '@labstead/sdk/manifest';
import { z } from 'zod';
import { call, read } from './call.ts';

export type {
  ActionEntry,
  CollectorEntry,
  ConnectEntry,
  KindEntry,
  PluginEntry,
  QuestionEntry,
} from '@labstead/sdk/manifest';

export interface PluginState {
  id: string;
  on: boolean;
  version: string;
  rights: Record<string, Rule>;
  settings: Record<string, unknown>;
  refresh: number | null;
  keep: number;
  updates: 'auto' | 'ask' | 'off';
  alerts: boolean;
  waiting?: { version: string; rights: string[]; declined?: true };
  fault?: string;
  memory: number;
}
export type Link = 'connected' | 'waiting' | 'connecting' | 'failed' | 'refused' | 'off';
export interface Connection {
  id: string;
  plugin: string;
  name: string;
  state: Link;
  fault?: string;
  about?: string;
  version?: string;
  fields: Record<string, string>;
  filled: string[];
  cannot?: string[];
  changed?: ChangedTrust;
  inbox?: string;
  app?: string;
  machine?: string;
  of?: string;
  from: 'found' | 'user' | 'import' | 'demo';
  since: number;
  checked: number | null;
}
export interface ChangedTrust {
  kind: 'certificate' | 'ssh';
  place: string;
  before: string;
  now: string;
}
export interface Trusted {
  kind: 'certificate' | 'ssh';
  place: string;
  fingerprint: string;
  subject?: string;
  issuer?: string;
  until?: string;
  since: number;
}
export interface Found {
  id: string;
  plugin: string;
  name: string;
  logo?: string;
  address?: string;
  app?: string;
  machine?: string;
  where: 'container' | 'cluster' | 'network' | 'socket' | 'git';
  apps?: number;
  helper?: string;
  opens?: boolean;
  unlock: boolean;
  makes?: string;
  needs: string[];
  join?: { network: string; ready: boolean };
  closed?: string;
  fresh: boolean;
  state: 'new' | 'connected' | 'ignored';
}
export interface PlatformPart {
  role: string;
  name: string;
  logo?: string;
  version?: string;
}
export interface Platform {
  id: string;
  name: string;
  logo: string;
  state: 'waiting' | 'checking' | 'found' | 'missing';
  plugin: string;
  connection?: string;
  found?: string;
  version?: string;
  numbers?: { label: string; value: number; unit?: 'bytes' }[];
  parts?: PlatformPart[];
  missing?: { reason: Lack; text: string; steps: HelpStep[] };
}
export interface ImportOffer {
  id: string;
  name: string;
  logo?: string;
  about: string;
  app?: string;
  ready: boolean;
  files: { name: string; what: string }[];
  done: number | null;
}
export interface Discovery {
  busy: boolean;
  at: number | null;
  network: { state: 'never' | 'busy' | 'done'; done: number | null; range?: string };
  main: string | null;
  platforms: Platform[];
  found: Found[];
  imports: ImportOffer[];
}

const id = z.string().max(200);
const fields = z.record(z.string(), z.string().max(20_000));
export const plugins = {
  'plugins.catalog': read<PluginEntry[]>('status', 'Lists every plugin that can be used')(z.object({})),
  'plugins.turn': call('plugins', 'Turns a plugin on or off')(z.object({ id, on: z.boolean() })),
  'plugins.rights': call(
    'plugins',
    'Changes what a plugin may do',
  )(z.object({ id, rights: z.record(z.string(), z.enum(['allow', 'ask', 'block'])) })),
  'plugins.settings': call(
    'plugins',
    'Changes the settings of a plugin, such as its refresh interval and days of history',
  )(
    z.object({
      id,
      settings: z.record(z.string(), z.unknown()).optional(),
      refresh: z.number().min(5).nullable().optional(),
      keep: z.number().min(1).max(3650).optional(),
      updates: z.enum(['auto', 'ask', 'off']).optional(),
      alerts: z.boolean().optional(),
    }),
  ),
  'plugins.add': call<{ id: string }>(
    'plugins',
    'Adds a plugin from another source',
  )(z.object({ source: z.string().max(500), replace: z.boolean().optional() })),
  'plugins.upload': call<{ id: string }>(
    'plugins',
    'Adds a plugin from the text of a YAML file or a built plugin',
  )(z.object({ name: z.string().max(200), text: z.string().min(1).max(5_000_000), replace: z.boolean().optional() })),
  'plugins.remove': call('plugins', 'Removes a plugin that was added')(z.object({ id })),
  'plugins.accept': call(
    'plugins',
    'Accepts the new permissions a plugin asks for after an update',
  )(z.object({ id, rights: z.record(z.string(), z.enum(['allow', 'ask', 'block'])) })),
  'plugins.decline': call(
    'plugins',
    'Declines the new permissions a plugin asks for, so the installed version stays until the next one',
  )(z.object({ id })),
  'connections.test': call<{
    ok: boolean;
    fault?: string;
    code?: string;
    about?: string;
    version?: string;
    same?: string;
  }>(
    'plugins',
    'Tests an address and key without saving them',
  )(z.object({ plugin: id, id: id.optional(), fields, app: id.optional() })),
  'connections.save': call<Connection>(
    'plugins',
    'Adds or changes a connection',
  )(
    z.object({
      id: id.optional(),
      plugin: id,
      name: z.string().max(60).optional(),
      fields,
      app: id.nullable().optional(),
    }),
  ),
  'connections.remove': call('plugins', 'Removes a connection and its keys')(z.object({ id })),
  'connections.trusted': read<Trusted[]>(
    'plugins',
    'Lists the certificates and SSH keys that are remembered for a connection',
  )(z.object({ id })),
  'connections.trust': call(
    'plugins',
    'Accepts a changed certificate or SSH key, or forgets a remembered one',
  )(z.object({ id, place: z.string().max(300), fingerprint: z.string().max(200).nullable() })),
  'connections.unlock': call<Connection>(
    'plugins',
    'Connects an app that was found, with the key from its own settings',
  )(z.object({ found: id })),
  'connections.signIn': call<{ code: string; link: string; until: number; poll: string }>(
    'plugins',
    'Starts signing in to a service with a code',
  )(z.object({ plugin: id, fields })),
  'connections.signed': call<{ state: 'waiting' | 'done' | 'refused'; connection?: Connection }>(
    'plugins',
    'Asks if signing in with a code is finished',
  )(z.object({ poll: z.string() })),
  'discovery.scan': call(
    'plugins',
    'Looks for apps and devices again',
  )(z.object({ network: z.boolean().default(false) })),
  'discovery.seek': call(
    'plugins',
    'Looks for the address of the apps of these plugins on this server, known machines and the home network',
  )(z.object({ plugins: z.array(id).max(100), network: z.boolean().default(false) })),
  'discovery.ignore': call(
    'plugins',
    'Ignores something that was found, or shows it again',
  )(z.object({ id, ignored: z.boolean() })),
  'discovery.join': call('plugins', 'Connects something that was found')(z.object({ id })),
};
export type { Tone };
