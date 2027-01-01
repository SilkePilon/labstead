import { type CallInput, type CallName, type CallOutput, calls } from '@labstead/protocol';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { Api, Handlers, Who } from '../core.ts';
import type { Foundation } from '../foundation.ts';
import { Problem } from '../problem.ts';
import { demoBlocks } from './demo.ts';
import { type Visit, visitOf } from './visit.ts';

export interface CallContext {
  request: Request;
  visit: Visit;
  reply: Headers;
  signal: AbortSignal;
  who: Who | null;
}
export type OwnContext = CallContext & { who: Who };
type Answer<N extends CallName> = Promise<CallOutput<N>> | CallOutput<N>;
type OpenHandlers = { [N in CallName]?: (input: CallInput<N>, context: CallContext) => Answer<N> };
type OwnHandlers = { [N in CallName]?: (input: CallInput<N>, context: OwnContext) => Answer<N> };
export type OpenTerminal = Parameters<Api['terminal']>[0];

export interface OwnApi extends Api {
  open(handlers: OpenHandlers): void;
  own(handlers: OwnHandlers): void;
  reply(request: Request): Headers;
  run(name: string, body: unknown, request: Request, signal: AbortSignal): Promise<unknown>;
  shell(): OpenTerminal | null;
}

const spoken = (error: z.ZodError) => {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[issue.path.join('.')] ??= issue.message;
  const [path, message] = Object.entries(fields)[0]!;
  return new Problem(422, 'input', path ? `${path}: ${message}` : message, { fields });
};

export const createApi = (core: Foundation): OwnApi => {
  const handlers = new Map<string, (input: never, context: CallContext) => unknown>();
  const seen = new WeakMap<Request, Promise<Who | null>>();
  const replies = new WeakMap<Request, Headers>();
  const byRequest = new Set<string>();
  const blocked = new Map<string, number>();
  let terminal: OpenTerminal | null = null;

  const add = (list: object) => {
    for (const [name, run] of Object.entries(list)) {
      if (!Object.hasOwn(calls, name)) throw new Error(`The call ${name} is not in the protocol`);
      if (handlers.has(name)) throw new Error(`Two parts answer the call ${name}`);
      handlers.set(name, run);
    }
  };
  const noteBlocked = (who: Who, name: string) => {
    const key = `${who.me.id} ${name}`;
    const now = Date.now();
    if (now - (blocked.get(key) ?? 0) < 60_000) return;
    if (blocked.size > 500) blocked.clear();
    blocked.set(key, now);
    core.audit.add({ who: who.me, what: `Tried ${name}`, result: 'blocked' });
  };
  const callOf = (name: string) => {
    const call = Object.hasOwn(calls, name) && handlers.has(name) ? calls[name as CallName] : undefined;
    if (!call) throw new Problem(404, 'call', `The call ${name} does not exist`);
    return call;
  };
  const allow = (name: string, who: Who | null) => {
    const { permission, reads } = callOf(name);
    if (permission === 'open') return;
    if (!who) throw new Problem(401, 'login', 'Sign in first');
    if (who.me.reads && !reads) throw new Problem(403, 'reads', 'This access token can only read');
    if (permission === 'anyone') return;
    try {
      if (permission !== 'owner') core.access.check(who.me, permission);
      else if (who.me.level !== 'owner') throw new Problem(403, 'owner', 'Only the owner can do this');
    } catch (error) {
      noteBlocked(who, name);
      throw error;
    }
  };
  const answer = async (name: string, body: unknown, who: Who | null, context: Omit<CallContext, 'who'>) => {
    allow(name, who);
    if (core.config.demo && demoBlocks(name)) throw new Problem(403, 'demo', 'Not available in the demo');
    const input = (callOf(name).input as z.ZodType).safeParse(body ?? {});
    if (!input.success) throw spoken(input.error);
    return handlers.get(name)!(input.data as never, { ...context, who });
  };
  const api: OwnApi = {
    routes: new Hono(),
    handle(list: Handlers) {
      add(
        Object.fromEntries(
          Object.entries(list).map(([name, run]) => [
            name,
            (input: never, { who, signal }: OwnContext) =>
              (run as (input: never, who: Who, signal: AbortSignal) => unknown)(input, who, signal),
          ]),
        ),
      );
    },
    open: add,
    own(list) {
      add(list);
      for (const name of Object.keys(list)) byRequest.add(name);
    },
    who(request) {
      const known = seen.get(request);
      if (known) return known;
      const found = core.auth.who(request, visitOf(request, core.config), api.reply(request));
      seen.set(request, found);
      return found;
    },
    reply(request) {
      const known = replies.get(request) ?? new Headers();
      replies.set(request, known);
      return known;
    },
    terminal(open) {
      terminal = open;
    },
    shell: () => terminal,
    async run(name, body, request, signal) {
      const call = callOf(name);
      const who = call.permission === 'open' ? null : await api.who(request);
      return answer(name, body, who, {
        request,
        signal,
        visit: visitOf(request, core.config),
        reply: api.reply(request),
      });
    },
    async call(name, input, who, signal = new AbortController().signal) {
      if (callOf(name).permission === 'open' || byRequest.has(name))
        throw new Problem(403, 'call', `${name} only works from the site`);
      return answer(name, input, who, { signal } as CallContext) as never;
    },
  };
  return api;
};
