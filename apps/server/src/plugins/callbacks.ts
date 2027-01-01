import {
  type Ability,
  type Item,
  type Json,
  type RunChunk,
  type RunOptions,
  type RunResult,
  type Source,
  sameRepo,
} from '@labstead/sdk';
import { type FaultCode, HostError, isFault } from '@labstead/sdk/runtime';
import type { Actor, Core } from '../core.ts';
import type { HostContext } from '../host/types.ts';
import { messageOf, Problem } from '../problem.ts';
import type { Keep } from './keep.ts';
import type { Runner } from './runner.ts';

type Callbacks = HostContext['callbacks'];
const LARGEST_OUTPUT = 8 * 2 ** 20;
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const gitKinds = ['app', 'gitops'];

export const createCallbacks = (core: Core, keep: Keep) => {
  const nobody = (): Actor => ({ me: core.access.system('automation') });

  function find(target: string): Item {
    const [, kind, id] = /^([a-zA-Z]+)\/(.+)$/.exec(target) ?? [];
    const named = kind && core.items.kind(kind) ? core.items.one(kind, id!) : undefined;
    const found =
      named ?? core.items.one('machine', target) ?? core.items.one('part', target) ?? core.items.one('app', target);
    if (!found) throw new HostError('missing', `There is no machine or app with the id ${target}`);
    return found;
  }

  function reach(runner: Runner, target: string): Item {
    const item = find(target);
    const { entry } = runner.shelved;
    const own = item.from.some(({ connection }) => connection === runner.id);
    const rule = core.plugins.state(entry.id)?.rights['use-machines'];
    if (!own && (!entry.sees.includes(item.kind) || (item.kind === 'machine' && rule !== 'allow')))
      throw new HostError('denied', `${entry.name} may not use ${item.name}`);
    return item;
  }

  const source = (item: Item, ability: Ability): Source | undefined => core.plugins.able(item.kind, item.id, ability);
  const need = (item: Item, ability: Ability, what: string): Source => {
    const found = source(item, ability);
    if (!found) throw new HostError('missing', `Nothing can ${what} on ${item.name}`);
    return found;
  };

  function stream(item: Item, command: string, options: RunOptions, actor: Actor): AsyncIterable<RunChunk> {
    const { connection } = need(item, 'run', 'run commands');
    return core.plugins.stream<RunChunk>(
      connection,
      ['runner', 'run'],
      { item, command, options } as unknown as Json,
      actor,
    );
  }
  async function run(item: Item, command: string, options: RunOptions, actor: Actor): Promise<RunResult> {
    const result: RunResult = { code: 0, out: '', err: '' };
    for await (const chunk of stream(item, command, options, actor)) {
      if ('code' in chunk) result.code = chunk.code;
      else if ('out' in chunk) result.out += chunk.out;
      else result.err += chunk.err;
      if (result.out.length + result.err.length > LARGEST_OUTPUT)
        throw new HostError('large', 'The command printed too much');
    }
    return result;
  }
  const fine = ({ code, out, err }: RunResult) => {
    if (code !== 0) throw new HostError('service', err.trim().slice(0, 300) || `The command ended with ${code}`);
    return out;
  };

  const files = {
    async read(item: Item, path: string, actor: Actor): Promise<Uint8Array> {
      const offers = source(item, 'files');
      if (offers)
        return core.plugins.call(offers.connection, ['files', 'read'], { item, path } as unknown as Json, actor);
      return Buffer.from(fine(await run(item, `base64 < ${quote(path)}`, {}, actor)), 'base64');
    },
    async write(item: Item, path: string, data: string | Uint8Array, actor: Actor): Promise<void> {
      const bytes = typeof data === 'string' ? Buffer.from(data) : data;
      const offers = source(item, 'files');
      const plugin = offers && core.plugins.loaded(offers.plugin)?.plugin;
      if (offers && plugin?.files?.write) {
        await core.plugins.call(
          offers.connection,
          ['files', 'write'],
          { item, path, data: bytes } as unknown as Json,
          actor,
        );
        return;
      }
      const input = Buffer.from(bytes).toString('base64');
      fine(await run(item, `base64 -d > ${quote(path)}`, { input }, actor));
    },
  };

  const repoAllowed = (runner: Runner, address: string) => {
    const { plugin, entry } = runner.shelved;
    const reads = plugin.setup || plugin.installer || entry.provides.includes('gitops');
    if (!reads) throw new HostError('denied', `${plugin.name} may not read repositories`);
    const known = gitKinds.some((kind) =>
      core.items.all(kind).some((item) => {
        const { repo } = item as unknown as { repo?: string };
        return repo !== undefined && sameRepo(repo, address);
      }),
    );
    if (!known) throw new HostError('denied', 'This repository does not belong to an app');
  };

  return {
    run,
    files,
    of(runner: Runner, given: Actor | undefined): Callbacks {
      const actor = given ?? nobody();
      const during = (signal: AbortSignal): Actor => ({ ...actor, signal });
      return {
        async items(kind, filter) {
          const { entry } = runner.shelved;
          if (![...entry.sees, ...entry.provides, ...entry.details].includes(kind))
            throw new HostError('denied', `${entry.name} does not say that it reads ${kind}`);
          const isOne = (id: string | undefined, wanted: string | undefined) => wanted === undefined || id === wanted;
          return core.items
            .all(kind)
            .filter((item) => isOne(item.app, filter.app) && isOne(item.machine, filter.machine))
            .filter(
              (item) => !filter.can || core.plugins.able(kind, item.id, filter.can as Ability),
            ) as unknown as Json[];
        },
        publish: (items) => void runner.take('watch', items, false, false),
        refresh: (collector) => runner.refresh({ collector }),
        keep: {
          get: async (key) => keep.get(runner.id, key),
          set: async (key, value) => keep.set(runner.id, key, value),
          delete: async (key) => keep.delete(runner.id, key),
        },
        git: {
          async tree(repo, options) {
            repoAllowed(runner, repo);
            return core.repos.tree(repo, options);
          },
          async read(repo, path, ref) {
            repoAllowed(runner, repo);
            return core.repos.read(repo, path, ref);
          },
        },
        step: (text, done) => actor.step?.(String(text), done),
        note: (text) => actor.note?.(String(text)),
        print: (text, level) => {
          if (actor.task) core.tasks.print(actor.task, text, level);
        },
        async act(action, target, input) {
          if (!given) throw new HostError('denied', 'Another action can only be started from an action');
          const item = reach(runner, target);
          const task = await core.tasks.act(
            { action, kind: item.kind, id: item.id, input },
            { me: given.me, site: 'home' },
          );
          const ended = await core.tasks.wait(task.id);
          if (ended.state !== 'done') throw new HostError('service', ended.fault ?? `${ended.what} did not finish`);
          return (ended.result ?? null) as Json;
        },
        run: async (target, command, options, signal) => run(reach(runner, target), command, options, during(signal)),
        stream: (target, command, options, signal) => stream(reach(runner, target), command, options, during(signal)),
        read: async (target, path, signal) => files.read(reach(runner, target), path, during(signal)),
        write: async (target, path, data, signal) => files.write(reach(runner, target), path, data, during(signal)),
      };
    },
  };
};
export type CallbackMaker = ReturnType<typeof createCallbacks>;

const codeOf = ({ code, status }: Problem): FaultCode =>
  isFault(code) ? code : status === 503 ? 'connect' : 'service';
export const asHostError = (error: unknown): unknown =>
  error instanceof Problem ? new HostError(codeOf(error), messageOf(error)) : error;
