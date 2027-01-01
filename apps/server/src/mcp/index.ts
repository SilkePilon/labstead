import type { Core, Module } from '../core.ts';
import { Problem } from '../problem.ts';
import type { createMcp } from './server.ts';

type Server = ReturnType<typeof createMcp>;
const PER_MINUTE = 240;

export const createMcpModule = (core: Core): Module & { loaded(): boolean } => {
  let server: Promise<Server> | null = null;
  const stops: (() => void)[] = [];
  const paces = new Map<string, { from: number; count: number }>();
  const close = () => {
    void server?.then((one) => one.close());
    server = null;
    paces.clear();
  };
  const pace = (id: string) => {
    const now = Date.now();
    const known = paces.get(id);
    const own = known && now - known.from < 60_000 ? known : { from: now, count: 0 };
    own.count++;
    paces.set(id, own);
    return own.count <= PER_MINUTE;
  };
  const fault = (status: number, message: string, headers: Record<string, string> = {}) =>
    Response.json({ jsonrpc: '2.0', id: null, error: { code: -32_000, message } }, { status, headers });

  return {
    name: 'mcp',
    loaded: () => server !== null,
    start() {
      core.api.routes.all('/mcp', async ({ req }) => {
        if (!core.settings.get().assistant.on) return new Response('Not found', { status: 404 });
        try {
          const who = await core.api.who(req.raw);
          if (!who) return fault(401, 'Sign in first', { 'www-authenticate': 'Bearer' });
          if (who.me.kind !== 'agent') return fault(403, 'This address is only for agents');
          if (!pace(who.me.id)) return fault(429, 'Too many requests', { 'retry-after': '60' });
          server ??= import('./server.ts').then(({ createMcp }) => createMcp(core));
          return await (await server).answer(req.raw, who);
        } catch (error) {
          if (error instanceof Problem) return fault(error.status, error.message);
          core.log('mcp').error('A request failed', { error });
          return fault(500, 'Something went wrong');
        }
      });
      stops.push(
        core.bus.on('settings', ({ settings }) => {
          if (!settings.assistant.on) close();
        }),
        core.bus.on('access', ({ account }) => {
          void server?.then((one) => one.changed(account));
        }),
      );
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
      close();
    },
  };
};
