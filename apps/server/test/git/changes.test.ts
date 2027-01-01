import { afterEach, describe, expect, it } from 'vitest';
import { HIDDEN } from '../../src/git/hide.ts';
import { MemoryGit } from './memory-git.ts';
import { MIB, manifest, world } from './world.ts';

const repo = 'https://git.example.com/alex/homelab.git';
const gitops = { memos: { path: 'apps/memos/app.yaml', repo }, whoami: { path: 'apps/whoami/app.yaml', repo } };
const local = { jellyfin: { path: '/opt/stacks/jellyfin/compose.yaml' } };
let here: ReturnType<typeof world> | undefined;
const open = (...args: Parameters<typeof world>) => (here = world(...args));
afterEach(() => here?.stop());

describe('a change without git', () => {
  it('shows the setup with the use and advice', async () => {
    const { call } = open(local);
    expect(await call('apps.setup', { id: 'jellyfin' })).toMatchObject({
      way: 'direct',
      setup: { memory: 128 * MIB },
      use: { memory: { peak: 100 * MIB, now: 90 * MIB, advice: 128 * MIB } },
      file: { path: local.jellyfin.path },
    });
  });
  it('plans, writes, lists and rolls back', async () => {
    const { call, files, finish, core } = open(local);
    const input = { id: 'jellyfin', change: { memory: 512 * MIB } };
    const plan = await call('apps.plan', input);
    expect(plan).toMatchObject({ way: 'direct', restarts: true, faults: [] });
    expect(plan.files[0].after).toContain('memory: 512Mi');
    expect(files.get(local.jellyfin.path)).toContain('128Mi');
    const task = await finish(await call('apps.apply', input));
    expect(task).toMatchObject({ state: 'done', what: 'Change memory of Jellyfin', result: { state: 'done' } });
    expect(files.get(local.jellyfin.path)).toContain('512Mi');
    const [change] = await call('apps.changes', { id: 'jellyfin', days: 30 });
    expect(change).toMatchObject({ what: 'Memory', from: '128 MiB', to: '512 MiB', who: 'Alex', undo: true });
    expect(await finish(await call('apps.undo', { id: 'jellyfin', change: change.id }))).toMatchObject({
      state: 'done',
    });
    expect(files.get(local.jellyfin.path)).toBe(manifest('jellyfin'));
    expect(core.calls.filter(({ path }) => path.join('.') === 'setup.apply')).toHaveLength(2);
    expect(core.calls.some(({ path }) => path.join('.') === 'setup.after')).toBe(false);
    const after = await call('apps.changes', { id: 'jellyfin', days: 30 });
    expect(after.map(({ icon, undo }: any) => [icon, undo])).toEqual([
      ['undo', true],
      ['memory', false],
    ]);
    expect(core.changes.list({ app: 'jellyfin' })).toHaveLength(2);
  });
  it('edits a whole file without showing its secrets', async () => {
    const { call, files, finish, core } = open(local);
    core.access.rule = (_me, permission) => (permission === 'secrets' ? 'ask' : 'allow');
    const [file] = await call('apps.files', { id: 'jellyfin' });
    expect(file).toMatchObject({ path: local.jellyfin.path, writes: true, hidden: ['ADMIN_TOKEN'] });
    expect(file.text).toContain(`value: ${HIDDEN}`);
    expect(JSON.stringify(await call('apps.setup', { id: 'jellyfin' }))).not.toContain('demo-token');
    const edit = (text: string) => ({ id: 'jellyfin', files: [{ path: file.path, version: file.version, text }] });
    const text = file.text.replace('value: prod', 'value: test');
    const plan = await call('apps.plan', edit(text));
    expect(plan.files[0].after).toContain('value: test');
    expect(JSON.stringify(plan)).not.toContain('demo-token');
    expect(await call('apps.plan', edit(text.replace('kind: Deployment', 'kind: [')))).toMatchObject({
      faults: [{ path: file.path, line: expect.any(Number) }],
    });
    expect(await finish(await call('apps.apply', edit(text)))).toMatchObject({ state: 'done' });
    expect(files.get(file.path)).toBe(manifest('jellyfin', { mode: 'test' }));
    await expect(call('apps.plan', edit(text))).rejects.toThrow('changed in the meantime');
  });
  it('writes several edits of one file after each other, and rolls them back', async () => {
    const { core, me, files } = open(local);
    const edits = [
      { id: 'jellyfin', change: { memory: 256 * MIB } },
      { id: 'jellyfin', change: { image: 'example/jellyfin:2.0.0' } },
    ];
    const record = await core.changes.run({ title: 'Both', type: 'update', edits }, { me });
    const both = manifest('jellyfin', { memory: 256, version: '2.0.0' });
    expect(files.get(local.jellyfin.path)).toBe(both);
    expect(record.files).toMatchObject([{ before: manifest('jellyfin'), after: both }]);
    await core.changes.undo(record.id, { me });
    expect(files.get(local.jellyfin.path)).toBe(manifest('jellyfin'));
  });
  it('reveals one value', async () => {
    const { call } = open(local);
    expect(await call('apps.reveal', { id: 'jellyfin', name: 'ADMIN_TOKEN' })).toEqual({ value: 'demo-token' });
    await expect(call('apps.reveal', { id: 'jellyfin', name: 'NOTHING' })).rejects.toThrow('no variable');
  });
});

describe('a change through a commit', () => {
  it('never touches the cluster and waits for the sync', async () => {
    const { call, git, finish, syncs, core } = open(gitops);
    expect(await call('apps.setup', { id: 'memos' })).toMatchObject({ way: 'commit', locks: {} });
    const task = await finish(await call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } }));
    expect(task).toMatchObject({ state: 'done', result: { state: 'done' } });
    expect(task.steps.map(({ text }) => text)).toEqual(['Committing…', 'Rolling out…', 'Starting…', 'Running']);
    expect(git.files()['apps/memos/app.yaml']).toBe(manifest('memos', { memory: 256 }));
    expect(syncs).toEqual(['memos']);
    expect(core.calls.some(({ path }) => path.join('.') === 'setup.apply')).toBe(false);
    expect(core.calls.some(({ path }) => path.join('.') === 'setup.after')).toBe(true);
  });
  it('plans again when the file changed just before the commit', async () => {
    const { call, git, finish } = open(gitops);
    git.before = () => git.push('meanwhile', { 'apps/memos/app.yaml': manifest('memos', { version: '1.1.0' }) });
    await finish(await call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } }));
    expect(git.files()['apps/memos/app.yaml']).toBe(manifest('memos', { version: '1.1.0', memory: 256 }));
  });
  it('keeps two changes of one file at the same time', async () => {
    const both = { path: 'all.yaml', repo };
    const { core, git, me } = open({ memos: both });
    await Promise.all([
      core.changes.run(
        { title: 'One', type: 'settings', edits: [{ id: 'memos', change: { memory: 256 * MIB } }] },
        { me },
      ),
      core.changes.run(
        { title: 'Two', type: 'update', edits: [{ id: 'memos', change: { image: 'example/memos:2.0.0' } }] },
        { me },
      ),
    ]);
    expect(git.files()['all.yaml']).toBe(manifest('memos', { memory: 256, version: '2.0.0' }));
  });
  it('puts several apps into one commit', async () => {
    const { core, git, me } = open(gitops);
    const before = git.commits.size;
    const edits = ['memos', 'whoami'].map((id) => ({ id, change: { image: `example/${id}:2.0.0` } }));
    const record = await core.changes.run({ title: 'Update 2 apps', type: 'update', edits }, { me });
    expect(git.commits.size).toBe(before + 1);
    expect(record).toMatchObject({ apps: ['memos', 'whoami'], state: 'done', commit: git.head });
    expect(git.files()['apps/whoami/app.yaml']).toContain('2.0.0');
  });
  it('refuses what it cannot do safely', async () => {
    const other = new MemoryGit('alex/other', { 'web/app.yaml': manifest('web') });
    const { core, call, git, me } = open(gitops, { gits: [other] });
    const files = [
      {
        path: 'web/app.yaml',
        before: manifest('web'),
        after: 'x: 1\n',
        repo: 'https://git.example.com/alex/other',
        branch: 'main',
      },
      { path: 'apps/memos/app.yaml', before: manifest('memos'), after: 'x: 1\n', repo, branch: 'main' },
    ];
    await expect(core.changes.plan({ title: 'x', type: 'other', files }, me)).rejects.toThrow('different repositories');
    git.writes = false;
    core.bus.emit('connection', {} as never);
    await expect(call('apps.plan', { id: 'memos', change: { memory: 256 * MIB } })).rejects.toThrow(
      'only allows reading',
    );
    expect((await call('apps.setup', { id: 'memos' })).locks.memory).toContain('only allows reading');
    git.answers.find = () => null;
    core.bus.emit('connection', {} as never);
    await expect(call('apps.plan', { id: 'memos', change: { memory: 256 * MIB } })).rejects.toThrow(
      'No connected git plugin',
    );
    core.answer('setup.plan', () => ({ files: [{ path: 'live.yaml', before: 'a: 1\n', after: 'a: 2\n' }] }));
    await expect(call('apps.plan', { id: 'memos', change: { memory: 256 * MIB } })).rejects.toThrow('GitOps');
  });
  it('tells when the app does not start', async () => {
    const { call, finish, core } = open(gitops);
    core.answer('setup.after', () => {
      throw new Error('Image not found');
    });
    const task = await finish(await call('apps.apply', { id: 'memos', change: { image: 'example/memos:9' } }));
    expect(task).toMatchObject({ state: 'failed', fault: 'Image not found' });
    const [change] = await call('apps.changes', { id: 'memos', days: 30 });
    expect(change).toMatchObject({ broke: true, undo: true, from: '1.0.0', to: '9' });
  });
});

describe('a change through a pull request', () => {
  const propose = async (world: ReturnType<typeof open>, memory = 256) => {
    world.setting('pull');
    const task = await world.finish(await world.call('apps.apply', { id: 'memos', change: { memory: memory * MIB } }));
    expect(task).toMatchObject({ state: 'done', result: { state: 'open', pull: { id: '1' } } });
    return (task.result as { change: string }).change;
  };

  it('waits, shows itself, and merges from here', async () => {
    const now = open(gitops);
    const change = await propose(now);
    expect(now.git.files()['apps/memos/app.yaml']).toBe(manifest('memos'));
    const { pending } = await now.call('apps.setup', { id: 'memos' });
    expect(pending).toMatchObject({ id: change, state: 'open', change: { memory: 256 * MIB }, pull: { id: '1' } });
    await expect(now.call('apps.apply', { id: 'memos', change: { memory: 1 } })).rejects.toThrow('not finished');
    const task = await now.finish(await now.call('apps.merge', { id: 'memos', change }));
    expect(task.steps.map(({ text }) => text)).toEqual(['Merging…', 'Rolling out…', 'Starting…', 'Running']);
    expect(now.git.files()['apps/memos/app.yaml']).toBe(manifest('memos', { memory: 256 }));
    expect((await now.call('apps.setup', { id: 'memos' })).pending).toBeUndefined();
    expect(await now.call('apps.changes', { id: 'memos', days: 10 })).toMatchObject([{ id: change, what: 'Memory' }]);
  });
  it('notices a merge and a close elsewhere', async () => {
    const now = open(gitops);
    const change = await propose(now);
    now.git.merge('1');
    now.core.put('pullRequest', [], ['alex/homelab#1']);
    await expect.poll(() => now.core.changes.get(change)).toMatchObject({ state: 'done', commit: now.git.head });
    now.setting('pull');
    const next = await now.finish(await now.call('apps.apply', { id: 'whoami', change: { memory: 64 * MIB } }));
    now.git.pulls[1]!.state = 'closed';
    now.core.put('pullRequest', [], ['alex/homelab#2']);
    const { change: id } = next.result as { change: string };
    await expect.poll(() => now.core.changes.get(id)).toMatchObject({ state: 'closed' });
  });
  it('closes from here', async () => {
    const now = open(gitops);
    const change = await propose(now);
    await now.call('apps.close', { id: 'memos', change });
    expect(now.git.pulls[0]!.state).toBe('closed');
    await expect(now.call('apps.merge', { id: 'memos', change })).rejects.toThrow('does not wait');
    expect(now.core.changes.get(change)).toMatchObject({ state: 'closed' });
  });
  it('says why a merge is blocked and stays open', async () => {
    const now = open(gitops);
    const change = await propose(now);
    now.git.pulls[0]!.blocked = 'A review is required';
    expect(await now.finish(await now.call('apps.merge', { id: 'memos', change }))).toMatchObject({
      fault: 'A review is required',
    });
    expect(now.core.changes.get(change)).toMatchObject({ state: 'open', pull: { blocked: 'A review is required' } });
  });
  it('opens a fresh pull request when the files changed', async () => {
    const now = open(gitops);
    const change = await propose(now);
    now.git.push('meanwhile', { 'apps/memos/app.yaml': manifest('memos', { version: '1.1.0' }) });
    expect(await now.finish(await now.call('apps.merge', { id: 'memos', change }))).toMatchObject({ state: 'done' });
    expect(now.git.pulls.map(({ state }) => state)).toEqual(['closed', 'merged']);
    expect(now.git.files()['apps/memos/app.yaml']).toBe(manifest('memos', { version: '1.1.0', memory: 256 }));
  });
  it('is used when the branch is protected', async () => {
    const now = open(gitops);
    now.git.closed = true;
    const task = await now.finish(await now.call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } }));
    expect(task).toMatchObject({ result: { state: 'open', pull: { id: '1' } } });
  });
  it('merges itself when asked', async () => {
    const { core, git, me } = open(gitops);
    const order = {
      title: 'Update',
      type: 'update' as const,
      way: 'pull' as const,
      merge: true,
      edits: [{ id: 'memos', change: { image: 'example/memos:2.0.0' } }],
    };
    const stages: string[] = [];
    const record = await core.changes.run(order, {
      me,
      stage: (stage, state) => void stages.push(`${stage} ${state}`),
    });
    expect(record).toMatchObject({ state: 'done', commit: git.head, way: 'pull' });
    expect(stages).toEqual(['write busy', 'write done', 'sync busy', 'sync done', 'start busy', 'start done']);
  });
});

describe('a container of an app', () => {
  it('is found again after it was replaced', async () => {
    const { core, git, me } = open(gitops);
    const from = [{ plugin: 'kube', connection: 'kube-1', id: 'x' }];
    const pod = (id: string, version: string) => ({
      id,
      app: 'memos',
      state: 'running',
      type: 'pod',
      image: `example/memos:${version}`,
      from,
    });
    core.put('part', [pod('memos-abc', '1.0.0')]);
    const edits = [{ kind: 'part' as const, id: 'memos-abc', change: { image: 'example/memos:2.0.0' } }];
    const record = await core.changes.run({ title: 'Update', type: 'update', edits }, { me });
    expect(git.files()['apps/memos/app.yaml']).toContain('memos:2.0.0');
    core.put('part', [pod('memos-def', '2.0.0')], ['memos-abc']);
    await core.changes.undo(record.id, { me });
    expect(git.files()['apps/memos/app.yaml']).toBe(manifest('memos'));
  });
});

describe('a tag that moves', () => {
  const digest = (letter: string) => `sha256:${letter.repeat(64)}`;
  const pod = (letter: string) => ({
    id: 'jellyfin-1',
    app: 'jellyfin',
    state: 'running',
    type: 'container',
    image: 'example/jellyfin:1.0.0',
    version: '1.0.0',
    digest: digest(letter),
    startedAt: Date.now(),
    from: [{ plugin: 'kube', connection: 'kube-1', id: 'x' }],
  });
  const same = {
    title: 'Update',
    type: 'update' as const,
    edits: [{ id: 'jellyfin', change: { image: 'example/jellyfin:1.0.0' } }],
  };

  it('is pulled again without a change of files, and goes back by digest', async () => {
    const { core, me, files, call } = open(local);
    core.put('part', [pod('a')]);
    expect(await core.changes.plan(same, me)).toMatchObject({ files: [], way: 'direct', faults: [] });
    await expect(core.changes.plan({ ...same, type: 'settings' }, me)).rejects.toThrow('Nothing changes');
    const record = await core.changes.run(same, { me });
    const applied = core.calls.filter(({ path }) => path.join('.') === 'setup.apply');
    expect(applied).toMatchObject([{ args: { change: { image: 'example/jellyfin:1.0.0' }, files: [] } }]);
    core.put('part', [pod('b')]);
    expect(await call('apps.changes', { id: 'jellyfin', days: 30 })).toMatchObject([
      { id: record.id, what: 'jellyfin', from: 'aaaaaaa', to: 'bbbbbbb', undo: true },
    ]);
    await core.changes.undo(record.id, { me });
    expect(files.get(local.jellyfin.path)).toContain(`image: example/jellyfin:1.0.0@${digest('a')}`);
  });
  it('makes no commit for an app in git', async () => {
    const { core, me, git } = open(gitops);
    const before = git.commits.size;
    const edits = [{ id: 'memos', change: { image: 'example/memos:1.0.0' } }];
    expect(await core.changes.run({ ...same, edits }, { me })).toMatchObject({
      way: 'direct',
      state: 'done',
      files: [],
    });
    expect(git.commits.size).toBe(before);
  });
});

describe('changes of the last 30 days', () => {
  const day = 86_400_000;
  it('names commits by their lines and rolls one back', async () => {
    const { call, git, finish } = open(gitops);
    const write = (title: string, more: object, days: number, author?: string) =>
      git.push(title, { 'apps/memos/app.yaml': manifest('memos', more) }, { time: Date.now() - days * day, author });
    write('chore(deps): update memos', { version: '1.1.0' }, 10, 'renovate[bot]');
    write('More room', { version: '1.1.0', memory: 256 }, 5);
    git.push('Other app', { 'apps/whoami/app.yaml': manifest('whoami', { memory: 1 }) }, { time: Date.now() - day });
    const list = await call('apps.changes', { id: 'memos', days: 30 });
    expect(list).toMatchObject([
      { what: 'Memory', from: '128 MiB', to: '256 MiB', undo: true },
      { what: 'memos', from: '1.0.0', to: '1.1.0', who: 'renovate[bot]', icon: 'update' },
      { what: 'Installation', undo: false },
    ]);
    const diffs = () => here!.core.calls.filter(({ path }) => path.join('.') === 'git.diff').length;
    const before = diffs();
    await call('apps.changes', { id: 'memos', days: 30 });
    expect(diffs()).toBe(before);
    expect(await finish(await call('apps.undo', { id: 'memos', change: list[1].id }))).toMatchObject({ state: 'done' });
    expect(git.files()['apps/memos/app.yaml']).toBe(manifest('memos', { memory: 256 }));
    expect(await finish(await call('apps.undo', { id: 'memos', change: list[1].id }))).toMatchObject({
      state: 'failed',
    });
  });
  it('sees a new image that nobody wrote here', async () => {
    const { call, core, files, finish } = open(local);
    const part = (version: string) => ({
      id: 'jellyfin-1',
      app: 'jellyfin',
      state: 'running',
      type: 'container',
      image: `example/jellyfin:${version}`,
      version,
      startedAt: Date.now(),
      from: [{ plugin: 'kube', connection: 'kube-1', id: 'x' }],
    });
    core.put('part', [part('1.0.0')]);
    files.set(local.jellyfin.path, manifest('jellyfin', { version: '1.1.0' }));
    core.put('part', [part('1.1.0')]);
    const [seen] = await call('apps.changes', { id: 'jellyfin', days: 30 });
    expect(seen).toMatchObject({ what: 'jellyfin', from: '1.0.0', to: '1.1.0', who: 'Kubernetes', undo: true });
    await finish(await call('apps.undo', { id: 'jellyfin', change: seen.id }));
    expect(files.get(local.jellyfin.path)).toBe(manifest('jellyfin'));
    expect(core.items.all('change').map(({ id }) => id)).toBeDefined();
  });
});

describe('a service without pull requests', () => {
  const robot = { id: 'rules', name: 'Rules', kind: 'automation', can: {}, apps: null } as never;
  const edits = [{ id: 'memos', change: { memory: 256 * MIB } }];

  it('gets a commit, also when pull requests are wanted', async () => {
    const { call, git, finish, setting } = open(gitops, { pulls: null });
    setting('pull');
    const input = { id: 'memos', change: { memory: 256 * MIB } };
    expect(await call('apps.setup', { id: 'memos' })).toMatchObject({ way: 'commit', pulls: null, locks: {} });
    expect(await call('apps.plan', input)).toMatchObject({ way: 'commit', pulls: null });
    expect(await finish(await call('apps.apply', input))).toMatchObject({ state: 'done' });
    expect(git.pulls).toEqual([]);
    expect(git.files()['apps/memos/app.yaml']).toContain('256Mi');
  });
  it('does not let a rule pass by the review that was asked for', async () => {
    const { core, git, setting } = open(gitops, { pulls: null });
    setting('pull');
    const before = git.head;
    const order = { title: 'Change memory of Memos', type: 'settings' as const, edits };
    await expect(core.changes.run(order, { me: robot })).rejects.toThrow('has no pull requests');
    expect(git.head).toBe(before);
    expect(await core.changes.run({ ...order, merge: true }, { me: robot })).toMatchObject({
      way: 'commit',
      state: 'done',
    });
  });
  it('says that the branch does not accept the commit', async () => {
    const { call, git, finish, problems } = open(gitops, { pulls: null });
    git.closed = true;
    expect(await finish(await call('apps.apply', { id: 'memos', change: edits[0]!.change }))).toMatchObject({
      state: 'failed',
    });
    expect(problems[0]).toBe('The branch main of alex/homelab does not accept the commit');
  });
});

it('uses the word of the service', async () => {
  const { call, finish, setting, tasks } = open(gitops, { pulls: { name: 'merge request' } });
  setting('pull');
  const task = await finish(await call('apps.apply', { id: 'memos', change: { memory: 256 * MIB } }));
  expect(tasks.get(task.id)!.steps.map(({ text }) => text)).toContain('Opening merge request…');
  expect(await call('apps.setup', { id: 'memos' })).toMatchObject({ pending: { pull: { name: 'merge request' } } });
});
