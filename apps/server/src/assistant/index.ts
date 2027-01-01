import { chatSchema } from '@labstead/protocol';
import type { Core, Module } from '../core.ts';
import { Problem } from '../problem.ts';
import type { createEngine } from './engine.ts';
import { createMade } from './made.ts';
import type { Repair } from './mend.ts';
import { migrations } from './migrations.ts';
import type { OpenModel } from './providers.ts';
import { createReports } from './reports.ts';
import { createTalks } from './talks.ts';

type Engine = ReturnType<typeof createEngine>;
const MOST_BODY = 200_000;
const off = () => new Problem(404, 'call', 'Not available');

export interface Assistant extends Module {
  loaded(): boolean;
  mend(input: Repair): ReturnType<Engine['mend']>;
}
const running = new WeakMap<Core, Assistant>();
export const assistantOf = (core: Core) => running.get(core);
export const createAssistant = (core: Core, open?: OpenModel): Assistant => {
  core.db.migrate(migrations);
  const talks = createTalks(core);
  const reports = createReports(core);
  let engine: Promise<Engine> | null = null;
  const on = () => core.settings.get().assistant.on;
  const need = (): Promise<Engine> => {
    if (!on()) throw off();
    engine ??= import('./engine.ts').then(({ createEngine }) =>
      createEngine(core, { talks, reports, ...(open ? { open } : {}) }),
    );
    return engine;
  };
  const made = createMade(core, async () => (on() ? (await need()).brainName() : null));

  const stops: (() => void)[] = [];
  const reply = (work: (request: Request) => Promise<Response>) => async (context: { req: { raw: Request } }) => {
    try {
      return await work(context.req.raw);
    } catch (error) {
      if (!(error instanceof Problem)) core.log('assistant').error('A chat request failed', { error });
      const { status, code, message, retryAfter } =
        error instanceof Problem
          ? error
          : { status: 500, code: 'fault', message: 'Something went wrong', retryAfter: undefined };
      return Response.json({ code, message, ...(retryAfter ? { retryAfter } : {}) }, { status });
    }
  };
  const visitor = async (request: Request) => {
    if (!on()) throw off();
    const who = await core.api.who(request);
    if (!who) throw new Problem(401, 'login', 'Sign in first');
    core.access.check(who.me, 'status', who.me.apps?.[0]);
    return who;
  };

  const module: Assistant = {
    name: 'assistant',
    loaded: () => engine !== null,
    mend: async (input) => (await need()).mend(input),
    start() {
      core.live.source('talks', (who) => (on() ? talks.heads(who.me.id) : []));
      core.live.filter('talks', (who, entry) => (entry as { by?: string }).by === who.me.id);
      core.api.handle({
        'assistant.models': async () => (await need()).modelList(),
        'assistant.talks': (_, who) => (on() ? talks.heads(who.me.id) : []),
        'assistant.talk': ({ id }, who) => {
          if (!on()) throw off();
          return talks.read(id, who.me.id);
        },
        'assistant.forget': async ({ id }, who) => (await need()).chat.forget(id, who),
        'assistant.stop': async ({ id }, who) => (await need()).chat.stop(id, who),
        'assistant.usage': async () => (await need()).usage.month(),
        'assistant.draft': async (input, who, signal) => (await need()).draft(input, who, signal),
        'assistant.keep': (input, who) => made.keep(input, who),
        'assistant.drop': ({ id }) => made.drop(id),
        'assistant.look': async ({ issue }, who) => (await need()).detective.look(issue, who),
      });
      core.api.routes.post(
        '/api/chat',
        reply(async (request) => {
          const who = await visitor(request);
          const text = await request.text();
          if (text.length > MOST_BODY) throw new Problem(413, 'size', 'The question is too long');
          const input = chatSchema.safeParse(parsed(text));
          if (!input.success) throw new Problem(422, 'input', input.error.issues[0]?.message ?? 'Wrong input');
          const one = await need();
          return one.streamOf(await one.chat.ask(input.data, who));
        }),
      );
      core.api.routes.get(
        '/api/chat/:id/stream',
        reply(async (request) => {
          const who = await visitor(request);
          const id = decodeURIComponent(new URL(request.url).pathname.split('/').at(-2) ?? '');
          const one = await need();
          const run = one.chat.follow(id, who);
          return run ? one.streamOf(run) : new Response(null, { status: 204 });
        }),
      );
      stops.push(
        core.bus.on('settings', ({ settings, before }) => {
          if (settings.assistant.on === before.assistant.on) return;
          if (!settings.assistant.on) {
            void engine?.then((one) => one.close());
            engine = null;
          } else void wake();
          core.live.again('reports');
          core.live.again('talks');
        }),
        core.bus.on('task', ({ task }) => {
          if (on() && task.kind !== 'scan' && task.ended) void engine?.then((one) => one.decided(task));
        }),
        core.bus.on('issue', ({ issue, fresh }) => {
          if (fresh && on() && core.settings.get().assistant.investigate && issue.tone === 'bad') {
            void need().then((one) => one.detective.opened(issue));
          }
        }),
        core.bus.on('connection', ({ connection }) => {
          if (core.plugins.loaded(connection.plugin)?.entry.assistant) void engine?.then((one) => one.models.forget());
        }),
      );
      return wake();
    },
    async stop() {
      for (const stop of stops.splice(0)) stop();
      await engine?.then((one) => one.close());
      engine = null;
    },
  };
  running.set(core, module);
  return module;

  async function wake() {
    if (!on()) return;
    const open = core.db.get(
      "SELECT 1 FROM assistant_turns WHERE state IN ('streaming', 'approval') UNION ALL SELECT 1 FROM assistant_reports WHERE state IN ('busy', 'approval') LIMIT 1",
    );
    if (open) (await need()).wake();
  }
};
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Problem(400, 'json', 'The body is not valid JSON');
  }
};
