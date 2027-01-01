import { type Permission, permissions, type Rule } from '@labstead/sdk';
import { z } from 'zod';
import { call } from './call.ts';

export type AccountKind = 'user' | 'assistant' | 'agent';
export type WhoKind = AccountKind | 'automation';
export interface Account {
  id: string;
  kind: AccountKind;
  name: string;
  mail?: string;
  logo?: string;
  via: string;
  level: string;
  marks: Partial<Record<Permission, Rule>>;
  apps: string[] | null;
  paused: boolean;
  invited?: { until: number; link?: string };
  added: number;
  seen: number | null;
}
export interface Me {
  id: string;
  name: string;
  kind: WhoKind;
  level: string;
  can: Record<Permission, Rule>;
  apps: string[] | null;
  person?: { id: string; name: string };
  reads?: boolean;
}
export interface SignInMethod {
  id: string;
  type: 'passkey' | 'password';
  name: string;
  added: number;
  used: number | null;
  host?: string;
  here: boolean;
}
export type Way = 'passkey' | 'password';
export interface Ticket {
  name: string;
  reason: 'claim' | 'invite' | 'return';
  until: number;
  ways: Way[];
}
export const failures = ['no_account', 'not_verified', 'paused', 'failed'] as const;
export type SignInFailure = (typeof failures)[number];
export interface SignInProvider {
  name: string;
  issuer: string;
  client: string;
  filled: boolean;
  on: boolean;
  level: string | null;
  passwords: boolean;
  redirect: string;
}
export interface KnownAddress {
  host: string;
  added: number | null;
}
export interface ReadToken {
  id: string;
  name: string;
  added: number;
  used: number | null;
}
export interface AgentRequest {
  client: string;
  name: string;
  address: string;
  known: Account | null;
  level: string;
  marks: Partial<Record<Permission, Rule>>;
  apps: string[] | null;
}
const marks = z.partialRecord(z.enum(permissions), z.enum(['allow', 'ask', 'block']));
const apps = z.array(z.string()).nullable();
const name = z.string().trim().min(1).max(40);
const ticket = z.string().min(8).max(100);
export const passwordSchema = z.string().min(12, 'Use 12 characters or more').max(128, 'Use 128 characters or fewer');
export const enterPath = (code: string) => `/#enter/${code}`;

const mail = z.union([z.literal(''), z.email().max(200)]);
const host = z.string().trim().toLowerCase().min(1).max(260);

export const login = {
  'login.claim': call<{ ticket: string; until: number }>(
    'open',
    'Starts making the owner account of a new site',
  )(
    z.object({
      name,
      code: z.string().max(40).optional(),
      timeZone: z.string().max(60).optional(),
      language: z.string().max(40).optional(),
    }),
  ),
  'login.ticket': call<Ticket>('open', 'Reads for whom an invite or login code is')(z.object({ ticket })),
  'login.password': call(
    'open',
    'Sets a password with an invite or login code, and signs in',
  )(z.object({ ticket, password: passwordSchema })),
  'login.enter': call(
    'open',
    'Signs in with a name and password',
  )(z.object({ name: z.string().trim().min(1).max(40), password: z.string().min(1).max(128) })),
  'login.provider': call<{ link: string }>(
    'open',
    'Starts signing in with the provider, and returns its address',
  )(z.object({})),
  'login.leave': call('anyone', 'Signs out here, or everywhere')(z.object({ everywhere: z.boolean().default(false) })),
};

export const access = {
  'access.list': call<Account[]>(
    'access',
    'Lists people, agents and the assistant with what they may do',
  )(z.object({})),
  'access.save': call<Account>(
    'access',
    'Changes the name, level, exceptions or apps of an account, or pauses it',
  )(
    z.object({
      id: z.string(),
      name: name.optional(),
      mail: mail.optional(),
      level: z.string().optional(),
      marks: marks.optional(),
      apps: apps.optional(),
      paused: z.boolean().optional(),
    }),
  ),
  'access.invite': call<{ account: Account; link: string }>(
    'access',
    'Makes an account and an invite link that works for 24 hours',
  )(z.object({ name, mail: mail.optional(), level: z.string(), marks: marks.optional(), apps: apps.optional() })),
  'access.agent': call<{ account: Account; token: string; address: string }>(
    'access',
    'Makes an account for an agent, with a token that is shown once',
  )(z.object({ name, client: z.string(), level: z.string(), marks: marks.optional(), apps: apps.optional() })),
  'access.remove': call('access', 'Removes an account')(z.object({ id: z.string() })),
  'access.methods': call<SignInMethod[]>('anyone', 'Lists the own passkeys and password')(z.object({})),
  'access.forget': call('anyone', 'Removes one of the own ways to sign in')(z.object({ method: z.string() })),
  'access.password': call(
    'anyone',
    'Sets or changes the own password',
  )(z.object({ current: z.string().max(128).optional(), next: passwordSchema })),
  'access.code': call<{ code: string; link: string; until: number }>(
    'access',
    'Makes a login code for someone who can not sign in anymore',
  )(z.object({ id: z.string() })),
  'access.expect': call<{ address: string; until: number }>(
    'access',
    'Keeps the level for an agent that is about to sign in, for 10 minutes',
  )(z.object({ client: z.string().max(40), level: z.string(), marks: marks.optional(), apps: apps.optional() })),
  'access.request': call<AgentRequest>(
    'access',
    'Reads which agent asks for access',
  )(z.object({ query: z.string().max(8000) })),
  'access.answer': call<{ link: string; account: Account | null }>(
    'access',
    'Connects the agent that asks for access, or declines it',
  )(
    z.object({
      query: z.string().max(8000),
      yes: z.boolean(),
      name: name.optional(),
      level: z.string().optional(),
      marks: marks.optional(),
      apps: apps.optional(),
    }),
  ),
  'access.provider': call<SignInProvider | null>('owner', 'Reads the sign-in provider')(z.object({})),
  'access.setProvider': call<SignInProvider | null>(
    'owner',
    'Sets up the sign-in provider, or removes it',
  )(
    z
      .object({
        name: z.string().trim().min(1).max(40),
        issuer: z.url({ protocol: /^https?$/ }).max(300),
        client: z.string().trim().min(1).max(300),
        secret: z.string().max(2000).optional(),
        on: z.boolean(),
        level: z.enum(['guest', 'member', 'admin']).nullable(),
        passwords: z.boolean(),
      })
      .nullable(),
  ),
  'access.addresses': call<KnownAddress[]>('access', 'Lists the addresses this site may be opened at')(z.object({})),
  'access.address': call('access', 'Allows an address, or removes it')(z.object({ host, allowed: z.boolean() })),
  'access.tokens': call<ReadToken[]>('anyone', 'Lists the own access tokens')(z.object({})),
  'access.addToken': call<{ token: string; entry: ReadToken }>(
    'anyone',
    'Makes an access token that can only read. It is shown once',
  )(z.object({ name })),
  'access.removeToken': call('anyone', 'Removes an own access token')(z.object({ id: z.string() })),
  'access.log': call<LogEntry[]>(
    'access',
    'Reads what people, agents and the assistant did',
  )(z.object({ before: z.number().optional(), who: z.string().optional(), limit: z.number().max(200).default(50) })),
};
export interface LogEntry {
  id: string;
  time: number;
  who: { id: string; name: string; kind: WhoKind };
  what: string;
  on?: { kind: string; id: string; name: string };
  result: 'done' | 'failed' | 'blocked' | 'waiting' | 'declined';
  note?: string;
}
