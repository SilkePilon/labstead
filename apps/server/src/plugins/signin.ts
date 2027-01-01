import { randomUUID } from 'node:crypto';
import type { PinSignIn, Plugin, SignIn } from '@labstead/sdk';
import { Problem } from '../problem.ts';
import { SECOND } from './time.ts';

const ANSWER_MS = 15 * SECOND;
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const MOST_OPEN = 20;
export const TOKEN_UNTIL = '__until';
export const REFRESH = '__refresh';

type Asked = { access: Answer } | 'waiting' | 'slower' | 'refused';
interface Open {
  plugin: string;
  fields: Record<string, string>;
  until: number;
  wait: number;
  next: number;
  ask: () => Promise<Asked>;
}
interface Begun {
  code: string;
  link: string;
  seconds: number;
  wait: number;
  ask: Open['ask'];
}
type Answer = Record<string, string | number | undefined>;
export interface Tokens {
  access: string;
  more: Record<string, string>;
}

const fill = (url: string, fields: Record<string, string>) => {
  const full = url.replace(/\{(\w+)\}/g, (_, name: string) => (fields[name] ?? '').replace(/\/$/, ''));
  if (!URL.canParse(full) || !/^https?:$/.test(new URL(full).protocol))
    throw new Problem(422, 'input', 'The address for signing in is not complete');
  return full;
};
const ask = async (url: string, options: RequestInit): Promise<Answer> => {
  const answer = await fetch(url, {
    ...options,
    headers: { accept: 'application/json', ...options.headers },
    redirect: 'error',
    signal: AbortSignal.timeout(ANSWER_MS),
  }).catch(() => {
    throw new Problem(502, 'connect', 'The service for signing in does not answer');
  });
  const read = (await answer.json().catch(() => undefined)) as Answer | undefined;
  if (!read || typeof read !== 'object')
    throw new Problem(502, 'answer', 'The service for signing in gives a strange answer');
  return read;
};
const post = (url: string, form: Record<string, string>) =>
  ask(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
const tokensOf = (answer: Answer, now: number, before?: string): Tokens => {
  const more: Record<string, string> = {};
  const refresh = answer.refresh_token ?? before;
  if (refresh) more[REFRESH] = String(refresh);
  if (Number(answer.expires_in) > 0) more[TOKEN_UNTIL] = String(now + Number(answer.expires_in) * SECOND);
  return { access: String(answer.access_token), more };
};

export const tokenField = (plugin: Plugin): string => {
  const secret = Object.entries(plugin.connect?.fields ?? {}).find(([, field]) => field.type === 'secret');
  if (!secret) throw new Problem(422, 'input', `${plugin.name} has no place for a key`);
  return secret[0];
};

const noCode = (name: string) => new Problem(502, 'answer', `${name} does not give a code for signing in`);

async function beginDevice(signIn: SignIn, name: string, fields: Record<string, string>): Promise<Begun> {
  const answer = await post(fill(signIn.device!, fields), { client_id: signIn.client, scope: signIn.scopes.join(' ') });
  const link = String(answer.verification_uri ?? answer.verification_url ?? '');
  if (!answer.device_code || !answer.user_code || !/^https?:\/\//.test(link)) throw noCode(name);
  const form = { client_id: signIn.client, device_code: String(answer.device_code), grant_type: GRANT };
  return {
    code: String(answer.user_code),
    link,
    seconds: Number(answer.expires_in) || 900,
    wait: Number(answer.interval) || 5,
    ask: async () => {
      const found = await post(fill(signIn.token, fields), form);
      if (found.access_token) return { access: found };
      if (found.error === 'authorization_pending') return 'waiting';
      return found.error === 'slow_down' ? 'slower' : 'refused';
    },
  };
}

async function beginPin(signIn: PinSignIn, name: string, fields: Record<string, string>): Promise<Begun> {
  const client = randomUUID();
  const headers = Object.fromEntries(
    Object.entries(signIn.headers ?? {}).map(([key, value]) => [key, value.replace('{client}', client)]),
  );
  const { id, code, expiresIn } = await ask(fill(signIn.pin, fields), { method: 'POST', headers });
  if (!id || !code) throw noCode(name);
  const more = { ...fields, id: encodeURIComponent(id), code: encodeURIComponent(code) };
  return {
    code: String(code),
    link: fill(signIn.link, more),
    seconds: Number(expiresIn) || 900,
    wait: 2,
    ask: async () => {
      const found = await ask(fill(signIn.check, more), { headers });
      if (found[signIn.token]) return { access: { access_token: found[signIn.token] } };
      return String(found.id) === String(id) ? 'waiting' : 'refused';
    },
  };
}

export const createSignIns = (now: () => number) => {
  const open = new Map<string, Open>();
  return {
    async begin(plugin: Plugin, fields: Record<string, string>) {
      const signIn = plugin.connect?.signIn;
      if (!signIn || (!('pin' in signIn) && !signIn.device))
        throw new Problem(422, 'input', `${plugin.name} does not offer signing in with a code`);
      tokenField(plugin);
      const begun =
        'pin' in signIn ? await beginPin(signIn, plugin.name, fields) : await beginDevice(signIn, plugin.name, fields);
      const poll = randomUUID();
      const until = now() + begun.seconds * SECOND;
      const wait = Math.max(1, begun.wait) * SECOND;
      for (const [id, one] of open) if (one.until < now()) open.delete(id);
      if (open.size >= MOST_OPEN) open.delete(open.keys().next().value!);
      open.set(poll, { plugin: plugin.id, fields, until, wait, next: now() + wait, ask: begun.ask });
      return { code: begun.code, link: begun.link, until, poll };
    },
    async check(
      poll: string,
    ): Promise<'waiting' | 'refused' | (Tokens & { plugin: string; fields: Record<string, string> })> {
      const one = open.get(poll);
      if (!one || one.until < now()) {
        open.delete(poll);
        return 'refused';
      }
      if (now() < one.next) return 'waiting';
      one.next = now() + one.wait;
      const answer = await one.ask();
      if (typeof answer === 'object') {
        open.delete(poll);
        return { ...tokensOf(answer.access, now()), plugin: one.plugin, fields: one.fields };
      }
      if (answer === 'refused') {
        open.delete(poll);
        return answer;
      }
      if (answer === 'slower') {
        one.wait += 5 * SECOND;
        one.next = now() + one.wait;
      }
      return 'waiting';
    },
    async renew(signIn: SignIn | PinSignIn, fields: Record<string, string>, refresh: string): Promise<Tokens> {
      if ('pin' in signIn) throw new Problem(401, 'login', 'The sign-in has expired');
      const form = { client_id: signIn.client, grant_type: 'refresh_token', refresh_token: refresh };
      const answer = await post(fill(signIn.token, fields), form);
      if (!answer.access_token) throw new Problem(401, 'login', 'The sign-in has expired');
      return tokensOf(answer, now(), refresh);
    },
  };
};
export type SignIns = ReturnType<typeof createSignIns>;
