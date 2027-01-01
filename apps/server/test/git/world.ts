import { execFile } from 'node:child_process';
import type { Task } from '@labstead/protocol';
import type { Change, Setup } from '@labstead/sdk';
import type { Changes, Core, Module, Tasks } from '../../src/core.ts';
import { createChanges, createRepos } from '../../src/git/index.ts';
import type { GitRepos } from '../../src/git/repos.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';
import { MemoryGit } from './memory-git.ts';

export const MIB = 1024 ** 2;
export const manifest = (name: string, more: { version?: string; memory?: number; mode?: string } = {}) => `# ${name}
kind: Deployment
metadata:
  name: ${name}
spec:
  template:
    spec:
      containers:
        - name: ${name}
          image: example/${name}:${more.version ?? '1.0.0'}
          env:
            - name: MODE
              value: ${more.mode ?? 'prod'}
            - name: ADMIN_TOKEN
              value: demo-token
          resources:
            limits:
              memory: ${more.memory ?? 128}Mi
          # end
`;
const edit = (text: string, change: Partial<Setup>) =>
  text
    .replace(/image: .*/, (line) => (change.image ? `image: ${change.image}` : line))
    .replace(/memory: .*/, (line) => (change.memory ? `memory: ${change.memory / MIB}Mi` : line));
const settingsOf = (text: string): Setup => ({
  image: /image: (.*)/.exec(text)![1]!,
  memory: Number(/memory: (\d+)Mi/.exec(text)![1]) * MIB,
  variables: [...text.matchAll(/- name: ([A-Z_]+)\n\s+value: (.*)/g)].map(([, name, value]) => ({
    name: name!,
    value: value!,
  })),
});

export interface Spot {
  path: string;
  repo?: string;
}
export const world = (
  apps: Record<string, Spot>,
  more: { database?: string; files?: Record<string, string>; gits?: MemoryGit[]; pulls?: object | null } = {},
) => {
  const git = new MemoryGit(
    'alex/homelab',
    Object.fromEntries(
      Object.entries(apps)
        .filter(([, { repo }]) => repo)
        .map(([name, { path }]) => [path, manifest(name)]),
    ),
  );
  const gits = [git, ...(more.gits ?? [])];
  const files = new Map(
    Object.entries({
      ...Object.fromEntries(
        Object.entries(apps)
          .filter(([, { repo }]) => !repo)
          .map(([name, { path }]) => [path, manifest(name)]),
      ),
      ...more.files,
    }),
  );
  const tasks = new Map<string, Task & { done: null | number; work: Promise<void> }>();
  const problems: string[] = [];
  const facts = { sees: [], details: [], abilities: {}, actions: [] };
  const loaded = {
    kube: {
      entry: { name: 'Kubernetes', ...facts },
      plugin: { setup: { after: {}, files: {}, reveal: {} }, actions: {} },
    },
    argo: { entry: { name: 'Argo CD', ...facts }, plugin: { actions: { refresh: {}, sync: {} } } },
    git: {
      entry: { name: 'Forgejo', ...facts },
      plugin: { git: { pulls: more.pulls === undefined ? {} : (more.pulls ?? undefined) } },
    },
  } as Record<string, any>;

  const core = fakeCore(more.database) as FakeCore & { repos: GitRepos; changes: Changes & { module: Module } };
  const source = { plugin: 'kube', connection: 'kube-1', id: '' };
  const from = [source];
  Object.assign(core.plugins, {
    loaded: (id: string) => loaded[id],
    providers: () => gits.map((_, index) => ({ plugin: 'git', connection: `git-${index + 1}` })),
    able: (kind: string, _id: string, ability: string) =>
      (ability === 'setup' && kind === 'app') || (ability === 'run' && kind === 'machine') ? source : undefined,
    refresh() {},
  } satisfies Partial<Record<keyof Core['plugins'], unknown>>);
  Object.assign(core.items, { view: (kind: string, id: string) => core.items.one(kind, id) });
  Object.assign(core, {
    audit: { add: () => {}, read: () => [] },
    series: { peak: () => 100 * MIB, read: async () => [] },
    tasks: {
      start({ run, what, kind, by, on }) {
        const id = `task-${tasks.size + 1}`;
        const task = {
          id,
          what,
          kind,
          by,
          on,
          state: 'busy',
          steps: [],
          done: null,
          started: Date.now(),
          ended: null,
        } as unknown as Task;
        const signal = new AbortController().signal;
        const step = (text: string) => void task.steps.push({ text, time: Date.now(), state: 'done' });
        const work = Promise.resolve()
          .then(() => run({ id, signal, step, note: (text) => void (task.note = text) }))
          .then(
            (result) => void Object.assign(task, { state: 'done', result, ended: Date.now() }),
            (error: Error) => void Object.assign(task, { state: 'failed', fault: error.message, ended: Date.now() }),
          );
        tasks.set(id, Object.assign(task, { work }));
        return task;
      },
      print() {},
      get: (id) => tasks.get(id),
      async wait(id) {
        await tasks.get(id)!.work;
        return tasks.get(id)!;
      },
    } satisfies Partial<Tasks>,
  });
  const ofApp = (item: { id: string }) => apps[item.id]!;
  const textOf = ({ path, repo }: Spot) => (repo ? git.files()[path]! : files.get(path)!);
  core.answer('setup.read', ({ item }: { item: { id: string } }) => {
    const spot = ofApp(item);
    return { setup: settingsOf(textOf(spot)), restarts: ['image', 'memory'], file: spot };
  });
  core.answer('setup.plan', ({ item, change }: { item: { id: string }; change: Partial<Setup> }) => {
    const spot = ofApp(item);
    const before = textOf(spot);
    return { files: [{ ...spot, ...(spot.repo ? { branch: 'main' } : {}), before, after: edit(before, change) }] };
  });
  core.answer('setup.files', ({ item }: { item: { id: string } }) => {
    const spot = ofApp(item);
    return [{ ...spot, ...(spot.repo ? { branch: 'main' } : {}), text: textOf(spot), writes: true }];
  });
  core.answer('setup.apply', ({ files: changed }: { files: Change[] }) => {
    for (const { path, before, after } of changed) {
      if (files.get(path) !== before) throw new Error(`${path} changed`);
      files.set(path, after);
    }
  });
  core.answer('setup.after', () => undefined);
  core.answer('setup.reveal', () => 'demo-revealed');
  const syncs: string[] = [];
  const sync = ({ item }: { item: { id: string } }) => {
    syncs.push(item.id);
    setTimeout(
      () =>
        core.put('gitops', [
          { ...core.items.one('gitops', item.id)!, commit: git.head, state: 'synced', syncedAt: Date.now() },
        ]),
      5,
    );
  };
  core.answer('actions.refresh.run', sync as never);
  core.answer('actions.sync.run', sync as never);
  core.answer('runner.run', async function* ({ command }: { command: string }) {
    const { code, out, err } = await new Promise<{ code: number; out: string; err: string }>((done) =>
      execFile('sh', ['-c', command], (error, out, err) => done({ code: error ? Number(error.code) : 0, out, err })),
    );
    yield { out };
    yield { err };
    yield { code };
  } as never);
  const pullCalls = ['propose', 'pull', 'merge', 'close'];
  for (const what of Object.keys(git.answers))
    core.answer(`git.${pullCalls.includes(what) ? 'pulls.' : ''}${what}`, (args, connection) =>
      gits[Number(connection.split('-')[1]) - 1]!.answers[what]!(args),
    );

  core.put('machine', [{ id: 'mini', name: 'mini', state: 'online', from }]);
  for (const [id, { path, repo }] of Object.entries(apps)) {
    if (repo)
      core.put('gitops', [
        {
          id,
          name: id,
          state: 'synced',
          commit: git.head,
          repo,
          path: path.replace(/\/[^/]+$/, ''),
          branch: 'main',
          from: [{ plugin: 'argo', connection: 'argo-1', id }],
        },
      ]);
    core.put('app', [
      {
        id,
        name: id.charAt(0).toUpperCase() + id.slice(1),
        state: 'running',
        ready: 1,
        replicas: 1,
        memory: 90 * MIB,
        machines: ['mini'],
        ...(repo ? { gitops: id, repo } : { file: path }),
        from,
      },
    ]);
  }
  core.repos = createRepos(core);
  core.changes = createChanges(core);
  core.changes.module.start!(core);
  const me = { id: 'owner', name: 'Alex', kind: 'user', level: 'owner', can: {}, apps: null } as never;
  const call = async <N extends keyof FakeCore['handlers']>(name: N, input: unknown): Promise<any> =>
    (core.handlers[name] as (input: unknown, who: unknown, signal: unknown) => unknown)(input, { me, site: '' }, null);
  const finish = async (task: Task) => {
    const done = await core.tasks.wait(task.id);
    if (done.state === 'failed') problems.push(done.fault!);
    return done;
  };
  const setting = (save: 'direct' | 'commit' | 'pull') => {
    const now = core.settings.get();
    core.settings.get = () => ({ ...now, save });
  };
  const stop = () => core.changes.module.stop!(core);
  return { core, git, files, me, call, finish, setting, syncs, problems, stop, tasks };
};
