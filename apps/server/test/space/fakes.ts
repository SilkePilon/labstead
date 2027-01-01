import { type ChildProcess, spawn } from 'node:child_process';
import type { Task } from '@labstead/protocol';
import { type Item, permissions, type RunChunk, standardKinds } from '@labstead/sdk';
import type { Core, Handlers, Who } from '../../src/core.ts';
import { openDb } from '../../src/db/index.ts';

export type Shell = (input: string, signal: AbortSignal | undefined) => ChildProcess;
export const localShell: Shell = (_input, signal) => spawn('sh', ['-s'], { stdio: 'pipe', signal });

export async function* chunksOf(child: ChildProcess, input: string): AsyncIterable<RunChunk> {
  const queue: RunChunk[] = [];
  let wake = () => {};
  const push = (chunk: RunChunk) => {
    queue.push(chunk);
    wake();
  };
  child.stdout!.setEncoding('utf8').on('data', (out: string) => push({ out }));
  child.stderr!.setEncoding('utf8').on('data', (err: string) => push({ err }));
  child.on('error', () => push({ code: 130 }));
  child.on('close', (code) => push({ code: code ?? 130 }));
  child.stdin!.on('error', () => {});
  child.stdin!.end(input);
  for (;;) {
    while (queue.length) {
      const chunk = queue.shift()!;
      yield chunk;
      if ('code' in chunk) return;
    }
    await new Promise<void>((resolve) => {
      wake = resolve;
    });
  }
}

const can = Object.fromEntries(permissions.map((one) => [one, 'allow'])) as Who['me']['can'];
export const person = (change: Partial<Who['me']> = {}): Who => ({
  site: 'home.example',
  me: { id: 'alex', name: 'Alex', kind: 'user', level: 'owner', can, apps: null, ...change },
});

export const fakeCore = ({
  items = [],
  mounts,
  shell = localShell,
  db = ':memory:',
}: {
  items?: Partial<Item>[];
  mounts?: () => string[][];
  shell?: Shell;
  db?: string;
} = {}) => {
  const list = items.map((one) => ({
    from: [{ plugin: 'fake', connection: 'fake', id: one.id! }],
    seen: 0,
    ...one,
  })) as Item[];
  const applied = new Map<string, Record<string, unknown>[]>();
  const handlers: Handlers = {};
  const pages = new Map<string, (who: Who) => unknown>();
  const tasks = new Map<string, { task: Task; end: Promise<unknown> }>();
  const ran: string[] = [];
  const log: unknown[] = [];
  const acted: unknown[] = [];
  const quiet = {
    debug() {},
    info() {},
    warn: (...all: unknown[]) => log.push(all),
    error: (...all: unknown[]) => log.push(all),
  };
  const core = {
    log: () => quiet,
    db: openDb(db),
    bus: { on: () => () => {}, emit() {} },
    settings: { get: () => ({ units: { timeZone: 'Europe/Berlin' } }) },
    access: {
      rule: (me: Who['me'], permission: keyof typeof can) => me.can[permission],
      sees: (me: Who['me'], item: Item) =>
        me.can.pages !== 'block' && (me.apps === null || me.apps.includes(item.app!)),
      system: (name: string) => ({ ...person().me, id: name, name, kind: 'automation' }),
    },
    audit: { add: (entry: unknown) => log.push(entry) },
    live: { page: (topic: string, read: (who: Who) => unknown) => pages.set(topic, read), again() {} },
    api: { handle: (more: Handlers) => Object.assign(handlers, more) },
    items: {
      kind: (id: string) => standardKinds[id as 'app'],
      all: (kind: string) => list.filter((one) => one.kind === kind),
      one: (kind: string, id: string) => list.find((one) => one.kind === kind && one.id === id),
      apply: ({ items: more }: { items: Record<string, Record<string, unknown>[]> }) => {
        for (const [kind, drafts] of Object.entries(more)) applied.set(kind, drafts);
        return { faults: [] };
      },
    },
    plugins: {
      able: (_kind: string, id: string, ability: string) =>
        ability === 'run' ? { plugin: 'fake', connection: 'fake', id: `own-${id}` } : undefined,
      async *stream(
        _connection: string,
        path: string[],
        args: { options: { input: string } },
        actor: { signal?: AbortSignal },
      ) {
        const { input } = args.options;
        const part = input.trimEnd().split('\n').at(-1)!.split(' ')[0]!;
        ran.push(`${path.join('.')} ${part}`);
        if (part === 'survey' && mounts) {
          const token = /^TOKEN='(\w+)'/.exec(input)![1];
          yield { out: [...mounts(), ['end', '0']].map((row) => `${[token, ...row].join('\t')}\n`).join('') };
          return;
        }
        yield* chunksOf(shell(input, actor.signal), input);
      },
    },
    tasks: {
      start(input: Parameters<Core['tasks']['start']>[0]) {
        const id = `task-${tasks.size + 1}`;
        const stop = new AbortController();
        const task = {
          id,
          what: input.what,
          kind: input.kind,
          state: 'busy',
          steps: [],
          by: input.by,
          input: input.input,
        } as unknown as Task;
        const end = Promise.resolve()
          .then(() =>
            input.run({
              id,
              signal: stop.signal,
              step: (text) => task.steps.push({ text, time: 0, state: 'done' }),
              note: (text) => {
                task.note = text;
              },
            }),
          )
          .then(
            (result) => Object.assign(task, { state: 'done', result }),
            (error: Error) => Object.assign(task, { state: 'failed', fault: error.message }),
          );
        tasks.set(id, { task, end });
        return Object.assign(task, { stop: () => stop.abort() });
      },
      get: (id: string) => tasks.get(id)?.task,
      act: async (input: unknown) => {
        acted.push(input);
        return { id: 'acted' };
      },
    },
  };
  const wait = async (task: Task) => {
    await tasks.get(task.id)!.end;
    return task;
  };
  const call = async <N extends keyof Handlers & `space.${string}`>(name: N, input: unknown, who = person()) =>
    (await (handlers[name] as (...all: unknown[]) => unknown)(input, who, new AbortController().signal)) as Awaited<
      ReturnType<NonNullable<Handlers[N]>>
    >;
  return { core: core as unknown as Core, call, wait, applied, pages, ran, log, acted, list };
};
