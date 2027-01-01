import type { Server } from 'node:http';
import { createAdaptorServer, type HttpBindings } from '@hono/node-server';
import type { Trouble } from '@labstead/protocol';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { WebSocketServer } from 'ws';
import { fromAgents, problemOf } from '../auth/index.ts';
import type { Module } from '../core.ts';
import type { Foundation } from '../foundation.ts';
import { messageOf, Problem, StartFault } from '../problem.ts';
import { createLimits } from './limits.ts';
import { metricsText } from './metrics.ts';
import { receive } from './receive.ts';
import { createSite, policyFor } from './site.ts';
import { squeeze } from './squeeze.ts';
import { terminal } from './terminal.ts';
import { pathIn, peerOf, readVisit, sameOrigin, visitOf } from './visit.ts';

type Env = { Bindings: HttpBindings };
const MB = 1024 * 1024;
const LEAVE = 5000;
const fromElsewhere =
  'This request came from another site. Behind a proxy, pass the Host header on or set LABSTEAD_URL to the address in the browser';
const large = /^\/api\/(chat$|call\/(imports\.|plugins\.upload$))/;
const json = 'application/json; charset=utf-8';

export const createApp = (core: Foundation) => {
  const { config, api, auth, live } = core;
  const log = core.log('http');
  const app = new Hono<Env>({
    getPath: (request, options) =>
      pathIn(
        request,
        readVisit(request, config, peerOf((options as { env?: HttpBindings } | undefined)?.env?.incoming)),
      ),
  });
  const site = createSite(config.site, core.boot);
  const limits = createLimits();

  const trouble = async (request: Request, error: unknown) => {
    const known = problemOf(error);
    const problem =
      known instanceof Problem
        ? known
        : new Problem(500, 'failed', 'Something went wrong. The log of the server has the details');
    if (!(known instanceof Problem))
      log.error('A request failed', {
        path: pathIn(request, visitOf(request, config)).replace(/^\/in\/[^/]+/, '/in/[hidden]'),
        error,
      });
    const body: Trouble = {
      code: problem.code,
      message: problem.message,
      ...(problem.fields ? { fields: problem.fields } : {}),
      ...(problem.retryAfter ? { retryAfter: problem.retryAfter } : {}),
    };
    const headers = new Headers({ 'content-type': json, 'cache-control': 'no-store' });
    if (problem.retryAfter) headers.set('retry-after', String(problem.retryAfter));
    return new Response(JSON.stringify(body), { status: problem.status, headers });
  };
  const answer = async (request: Request, value: unknown) => {
    const headers = new Headers({ 'content-type': json, 'cache-control': 'no-store' });
    return new Response(await squeeze(request, JSON.stringify(value ?? null), headers), { headers });
  };
  const signedIn = async (request: Request) => {
    const who = await api.who(request);
    if (!who) throw new Problem(401, 'login', 'Sign in first');
    if (!request.headers.has('authorization') && !auth.addresses.knows(visitOf(request, config)))
      throw new Problem(403, 'address', 'This address is not known yet. An admin can allow it after signing in');
    return who;
  };
  const body = async (c: Context) => {
    if (!/^application\/json\b/i.test(c.req.header('content-type') ?? ''))
      throw new Problem(400, 'json', 'Send JSON with the content type application/json');
    try {
      return await c.req.json();
    } catch {
      throw new Problem(400, 'json', 'The request is not valid JSON');
    }
  };

  app.use(async (c, next) => {
    const request = c.req.raw;
    const visit = visitOf(request, config);
    await next();
    const { headers } = c.res;
    for (const cookie of api.reply(request).getSetCookie()) headers.append('set-cookie', cookie);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'same-origin');
    headers.set('x-robots-tag', 'noindex, nofollow');
    headers.set('cross-origin-opener-policy', 'same-origin');
    headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    if (!headers.has('content-security-policy')) headers.set('content-security-policy', policyFor([]));
    if (visit.origin.startsWith('https:')) headers.set('strict-transport-security', 'max-age=15552000');
  });
  app.onError((error, c) => trouble(c.req.raw, error));
  app.notFound((c) => trouble(c.req.raw, new Problem(404, 'path', 'This address does not exist')));

  app.use(async (c, next) => {
    const request = c.req.raw;
    if (request.method === 'GET' || request.method === 'HEAD' || c.req.path.startsWith('/in/')) return next();
    const byAgent = request.headers.has('authorization') || fromAgents.has(c.req.path.replace('/api/auth/', ''));
    if (!byAgent && !sameOrigin(request, visitOf(request, config), config))
      throw new Problem(403, 'origin', fromElsewhere);
    const most = large.test(c.req.path) ? 20 * MB : 2 * MB;
    return bodyLimit({
      maxSize: most,
      onError: () => {
        throw new Problem(413, 'size', `This is too large. The limit is ${most / MB} MB`);
      },
    })(c, next);
  });

  app.get('/health', (c) => {
    core.db.get('SELECT 1');
    return c.json({ ok: true });
  });
  app.get('/api/boot', async (c) => answer(c.req.raw, await core.boot(c.req.raw)));
  app.post('/api/call/:name', async (c) => {
    const name = c.req.param('name');
    const request = c.req.raw;
    if (!name.startsWith('login.') && name !== 'access.address') await signedIn(request);
    return answer(request, await api.run(name, await body(c), request, request.signal));
  });
  app.get('/api/read/:topic', async (c) =>
    answer(c.req.raw, live.read(c.req.param('topic'), await signedIn(c.req.raw))),
  );
  app.get('/metrics', async (c) => {
    const who = await signedIn(c.req.raw);
    if (!core.settings.get().metrics)
      throw new Problem(404, 'metrics', 'Metrics are off. Turn them on in the settings');
    const headers = new Headers({
      'content-type': 'text/plain; version=0.0.4; charset=utf-8',
      'cache-control': 'no-store',
    });
    return new Response(await squeeze(c.req.raw, metricsText(core, who), headers), { headers });
  });
  app.all('/in/*', async (c) => {
    const { ip } = visitOf(c.req.raw, config);
    limits.take(`in:${ip}`, 600, 60_000);
    limits.take(`in:${c.req.path.split('/')[2]}`, 1200, 60_000);
    return receive(core, c.req.raw, c.req.path);
  });
  app.get('/api/live', async (c) => {
    if (!sameOrigin(c.req.raw, visitOf(c.req.raw, config), config)) throw new Problem(403, 'origin', fromElsewhere);
    const who = await signedIn(c.req.raw);
    const topics = (c.req.query('topics') ?? '').split(',').filter((topic) => topic && topic.length < 100);
    return new Response(live.open(who, c.req.raw, topics.slice(0, 100)).stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
        'content-encoding': 'identity',
      },
    });
  });
  app.post('/api/live/:client', async (c) => {
    const who = await signedIn(c.req.raw);
    const { add, drop } = (await body(c)) as { add?: unknown; drop?: unknown };
    const list = (value: unknown) =>
      Array.isArray(value)
        ? value.filter((one): one is string => typeof one === 'string' && one.length < 100).slice(0, 100)
        : [];
    live.change(c.req.param('client'), who, list(add), list(drop));
    return answer(c.req.raw, null);
  });
  app.get('/api/terminal', async (c) => {
    await signedIn(c.req.raw);
    return terminal(core)(c);
  });
  app.all('/api/auth/*', async (c) => {
    const visit = visitOf(c.req.raw, config);
    const path = c.req.path;
    if (config.demo) throw new Problem(403, 'demo', 'Not available in the demo');
    if (path.endsWith('/oauth2/register')) limits.take(`register:${visit.ip}`, 20, 60 * 60_000);
    else limits.take(`auth:${visit.ip}`, 120, 60_000);
    return auth.handle(c.req.raw, visit);
  });
  app.get('/.well-known/:name{oauth.+}', (c) => {
    if (config.demo) throw new Problem(404, 'path', 'This address does not exist');
    return auth.handle(c.req.raw, visitOf(c.req.raw, config));
  });
  app.get('/logos/:slug', (c) => core.logos.answer(c.req.param('slug'), async () => Boolean(await api.who(c.req.raw))));

  app.use('/mcp', async (c, next) =>
    (await api.who(c.req.raw)) ? next() : auth.refuse(c.req.raw, visitOf(c.req.raw, config)),
  );
  app.use('/api/*', async (c, next) => {
    const { me } = await signedIn(c.req.raw);
    if (me.reads && c.req.method !== 'GET') throw new Problem(403, 'reads', 'This access token can only read');
    return next();
  });
  app.route('/', api.routes);
  app.get('*', async (c) => {
    if (c.req.path.startsWith('/api/')) throw new Problem(404, 'path', 'This address does not exist');
    return site(c.req.raw, visitOf(c.req.raw, config));
  });
  return app;
};

export interface Listening extends Module {
  port(): number;
}
export const createServer = (core: Foundation): Listening => {
  const log = core.log('http');
  let server: Server | null = null;
  const listen = (port: number, host: string) =>
    new Promise<Server>((done, fail) => {
      const sockets = new WebSocketServer({ noServer: true, maxPayload: MB, perMessageDeflate: false });
      const made = createAdaptorServer({
        fetch: createApp(core).fetch,
        hostname: host,
        websocket: { server: sockets as never },
      }) as Server;
      made.keepAliveTimeout = 75_000;
      made.headersTimeout = 30_000;
      made.requestTimeout = 120_000;
      made.once('error', fail);
      made.listen(port, host, () => {
        made.off('error', fail);
        made.on('error', (error) => log.error('The server had a problem', { error }));
        done(made);
      });
    });
  const portOf = () => {
    const address = server?.address();
    return address && typeof address === 'object' ? address.port : 0;
  };
  return {
    name: 'http',
    port: portOf,
    async start() {
      const { host, port, url } = core.config;
      try {
        server = await listen(port, host).catch((error: NodeJS.ErrnoException) => {
          if (host === '::' && (error.code === 'EAFNOSUPPORT' || error.code === 'EADDRNOTAVAIL'))
            return listen(port, '0.0.0.0');
          throw error;
        });
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code === 'EADDRINUSE')
          throw new StartFault(
            `Port ${port} is already in use. Stop the other program or choose another port with LABSTEAD_PORT`,
          );
        if (code === 'EACCES')
          throw new StartFault(`This user may not use port ${port}. Choose a port above 1024 with LABSTEAD_PORT`);
        throw new StartFault(`The server can not listen on ${host} port ${port} (${messageOf(error)})`);
      }
      log.info(`Ready on ${url ?? `http://localhost:${portOf()}`}`, { port: portOf() });
    },
    async stop() {
      const now = server;
      if (!now) return;
      server = null;
      const closed = new Promise<void>((done) => now.close(() => done()));
      core.live.close();
      now.closeIdleConnections();
      const timer = setTimeout(() => now.closeAllConnections(), LEAVE);
      await closed;
      clearTimeout(timer);
    },
  };
};
