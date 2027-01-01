import type { Change, Json } from '@labstead/sdk';
import type { Actor, ChangeRecord, ChangeRun, Core } from '../core.ts';
import { Problem } from '../problem.ts';
import { type App, type Around, imagePath } from './around.ts';
import { createConnecting } from './connect.ts';
import type { StoreEntry } from './format.ts';
import type { Made } from './make.ts';
import type { Target } from './targets.ts';
import { createWaiting, type Order } from './waiting.ts';

const MINUTE = 60_000;
export const INSTALL_MS = 40 * MINUTE;
const SEEN_MS = 2 * MINUTE;
const ASK_MS = 3000;

export interface Planned {
  entry: StoreEntry;
  target: Target;
  made: Made;
  files: Change[];
  warnings: string[];
}

export const createInstalling = (core: Core, around: Around) => {
  const log = core.log('store');
  const waiting = createWaiting(core);
  const connect = createConnecting(core, around);

  const ask = (connection: string, what: 'plan' | 'install', args: object, actor: Actor, timeoutMs: number) =>
    core.plugins.call<Json>(connection, ['installer', what], args as Json, actor, { timeoutMs });

  const appSeen = async ({ connection, plan }: Order, before: Set<string>, actor: Actor): Promise<App | undefined> => {
    const image = imagePath(plan.services[0]!.image);
    const late = Date.now() + SEEN_MS;
    while (Date.now() < late) {
      actor.signal?.throwIfAborted();
      const found = around
        .parts(connection)
        .find((one) => one.app && !before.has(one.id) && one.image && imagePath(one.image) === image);
      const app = found && (core.items.one('app', found.app!) as App | undefined);
      if (app) return app;
      core.plugins.refresh(connection, { kind: 'app' });
      await new Promise((done) => setTimeout(done, ASK_MS));
    }
    return undefined;
  };

  const start = async (order: Order, actor: Actor) => {
    const before = new Set(around.parts(order.connection).map(({ id }) => id));
    const machine = core.items
      .all('machine')
      .find((one) => one.id === order.target && one.from.some(({ connection }) => connection === order.connection));
    await ask(
      order.connection,
      'install',
      { ...(machine ? { machine } : {}), app: order.plan, files: order.files },
      actor,
      INSTALL_MS,
    );
    actor.step?.('Looking for the app…');
    const app = await appSeen(order, before, actor);
    const connected = app ? await connect(app, order.connect, order.address, actor) : [];
    return { app: app?.id, connected };
  };

  const orderOf = ({ entry, target, made, files }: Planned, by: string): Order => ({
    ...{ entry: entry.id, target: target.machine?.id ?? '', connection: target.connection },
    ...{ by, address: made.address, plan: made.plan, files },
    connect: Object.fromEntries(
      Object.entries(entry.connect).map(([plugin, fields]) => [
        plugin,
        Object.fromEntries(Object.entries(fields).map(([name, text]) => [name, made.render(text)])),
      ]),
    ),
  });

  const through = async (planned: Planned, order: Order, run: ChangeRun): Promise<ChangeRecord> => {
    const own = planned.files.filter(({ repo }) => !repo);
    if (own.length)
      await ask(order.connection, 'install', { app: { ...order.plan, services: [] }, files: own }, run, 5 * MINUTE);
    const record = await core.changes.run(
      {
        title: `Install ${planned.entry.name}`,
        type: 'install',
        text: planned.entry.link,
        files: planned.files.filter(({ repo }) => repo),
      },
      run,
    );
    if (record.state !== 'done') waiting.add(record.id, order);
    return record;
  };

  const finish = (change: string) => {
    const order = waiting.take(change);
    if (!order) return;
    const me = core.access.me(order.by) ?? core.access.system('store');
    core.tasks.start({
      ...{ what: `Start ${order.plan.name}`, kind: 'install', by: me, timeoutMs: INSTALL_MS },
      run: async ({ id, signal, step, note }) => start(order, { me, task: id, signal, step, note }),
    });
  };
  const look = ({ id, state }: Pick<ChangeRecord, 'id' | 'state'>) => {
    if (state === 'done') finish(id);
    if (state === 'closed' && waiting.take(id))
      log.info('The pull request of an installation was closed', { change: id });
  };

  return {
    plan: async ({ target, made }: Pick<Planned, 'target' | 'made'>, actor: Actor) => {
      const { machine, connection } = target;
      return (await ask(
        connection,
        'plan',
        { ...(machine ? { machine } : {}), app: made.plan },
        actor,
        MINUTE,
      )) as unknown as {
        files: Change[];
        warnings: string[];
      };
    },
    async run(planned: Planned, actor: Actor & { me: ChangeRun['me'] }) {
      const order = orderOf(planned, actor.me.id);
      if (!planned.files.length) throw new Problem(502, 'plan', 'There is nothing to install');
      if (!planned.files.some(({ repo }) => repo)) return start(order, actor);
      const record = await through(planned, order, actor);
      if (record.state !== 'done') return { change: record.id, state: record.state, link: record.link };
      return { change: record.id, link: record.link, ...(await start(order, actor)) };
    },
    begin() {
      for (const id of waiting.list()) {
        const record = core.changes.get(id);
        if (record) look(record);
      }
      return core.bus.on('change', ({ change }) => look(change));
    },
  };
};
