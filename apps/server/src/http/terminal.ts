import { upgradeWebSocket } from '@hono/node-server';
import type { TerminalInput } from '@labstead/protocol';
import type { Shell } from '@labstead/sdk';
import type { Context } from 'hono';
import type { Foundation } from '../foundation.ts';
import { messageOf, Problem } from '../problem.ts';
import { sameOrigin, visitOf } from './visit.ts';

const MOST_WAITING = 1024 * 1024;
const shortReason = (text: string) =>
  Buffer.from(text)
    .subarray(0, 120)
    .toString('utf8')
    .replace(/\uFFFD$/, '');

export const terminal = (core: Foundation) => {
  const log = core.log('terminal');
  return async (c: Context) => {
    const request = c.req.raw;
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
      throw new Problem(400, 'websocket', 'This address needs a websocket');
    const who = await core.api.who(request);
    if (!who) throw new Problem(401, 'login', 'Sign in first');
    if (!sameOrigin(request, visitOf(request, core.config), core.config))
      throw new Problem(403, 'origin', 'This request came from another site');
    if (core.config.demo) throw new Problem(403, 'demo', 'Not available in the demo');
    if (core.access.rule(who.me, 'shell') !== 'allow')
      throw new Problem(403, 'blocked', `${who.me.name} is not allowed to open a terminal`);
    const open = core.api.shell();
    if (!open) throw new Problem(404, 'terminal', 'Nothing here offers a terminal');
    const query = new URL(request.url).searchParams;

    let shell: Shell | null = null;
    let closed = false;
    const early: (string | Uint8Array)[] = [];
    const off = core.bus.on('access', ({ account }) => {
      if (account === who.me.id && core.access.rule(who.me, 'shell') !== 'allow') stop();
    });
    let stop = () => {
      closed = true;
    };
    const end = () => {
      closed = true;
      off();
      shell?.close();
    };
    return upgradeWebSocket(c, {
      async onOpen(_, socket) {
        const raw = socket.raw as unknown as { bufferedAmount: number };
        stop = () => socket.close(1008, 'Access changed');
        try {
          shell = await open(who, query);
          if (closed) return shell.close();
          for (const part of early.splice(0)) await shell.send(part);
          for await (const part of shell) {
            if (closed) break;
            socket.send(part as Uint8Array<ArrayBuffer>);
            while (!closed && raw.bufferedAmount > MOST_WAITING) await new Promise((done) => setTimeout(done, 20));
          }
          socket.close(1000, 'Closed');
        } catch (error) {
          log.debug('A terminal stopped', { error });
          socket.close(1011, shortReason(messageOf(error)));
        } finally {
          end();
        }
      },
      onMessage({ data }) {
        const pass = (part: string | Uint8Array) => {
          if (shell) void shell.send(part).catch(() => {});
          else if (early.length < 100) early.push(part);
        };
        if (typeof data !== 'string') return pass(new Uint8Array(data as ArrayBuffer));
        try {
          const input = JSON.parse(data) as TerminalInput;
          if (input.type === 'text') pass(String(input.text));
          else if (input.cols > 0 && input.rows > 0)
            void shell?.resize(Math.min(input.cols, 1000), Math.min(input.rows, 1000)).catch(() => {});
        } catch {
          log.debug('A message from a terminal was not valid');
        }
      },
      onClose: end,
    });
  };
};
