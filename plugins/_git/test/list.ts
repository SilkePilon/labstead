import type { GitCommit, GitFile, GitPull, GitRepo, GitWritten } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { openPlugin, PushOptions } from './seed.ts';

type Stage = Awaited<ReturnType<typeof openPlugin>>;

export interface World {
  stage: Stage;
  repo: string;
  empty: string;
  addresses: string[];
  emptyAddress?: string;
  unknown: string;
  push(files: Record<string, string | null>, options?: PushOptions): Promise<string>;
  wrong?: Stage;
  reader?: Stage;
  protect?(branch: string): Promise<void>;
  author?: string;
  close(): Promise<void>;
}
export interface ListOptions {
  pulls: boolean;
  skip?: boolean;
  many?: number;
  open(): Promise<World>;
}

const first = 'services:\n  web:\n    image: nginx:1.29.0 # keep\n';
const second = first.replace('1.29.0', '1.29.1');
const third = first.replace('1.29.0', '1.30.0');
const odd = 'apps/umläut ü & co/wert #1 100%.yaml';
const hash = /^[0-9a-f]{40}$/;
const SLOW = 50_000;

export const gitList = (name: string, { pulls, skip = false, many = 5000, open }: ListOptions) =>
  describe.skipIf(skip)(name, { timeout: SLOW }, () => {
    let world: World;
    const on = <T>(stage: Stage, what: string, args: object) =>
      stage.call(['git', ...what.split('.')], [args], { timeoutMs: SLOW }) as Promise<T>;
    const git = <T>(what: string, args: object = {}) => on<T>(world.stage, what, { repo: world.repo, ...args });
    const textOf = (path: string, ref?: string) => git<string>('read', { path, ref });
    const write = (branch: string, files: object[], from?: string, stage = world.stage) =>
      on<GitWritten>(stage, 'commit', {
        ...{ repo: world.repo, branch, from, files, message: 'Change files\n\nRequested by Alex.' },
        author: { name: 'Alex', email: 'alex@example.com' },
      });
    const made = (written: GitWritten) => {
      if (!('id' in written)) throw new Error(`refused: ${JSON.stringify(written)}`);
      return written;
    };

    beforeAll(async () => {
      world = await open();
    }, SLOW);
    afterAll(async () => {
      await world?.close();
    }, SLOW);

    it('tells what it is connected to', async () => {
      expect(await world.stage.test()).toMatchObject({ name: expect.any(String) });
    });
    it('finds a repository by every form of its address, and no other one', async () => {
      for (const address of world.addresses)
        expect(await git<GitRepo>('find', { address }), address).toMatchObject({
          repo: world.repo,
          branch: 'main',
          writes: true,
          sure: true,
        });
      for (const address of [world.unknown, 'https://elsewhere.example.com/alex/home.git', 'not an address'])
        expect(await git('find', { address }), address).toBeNull();
    });
    it('writes several files in one commit, also with unusual names', async () => {
      const written = made(
        await write('main', [
          { path: 'apps/web/compose.yaml', before: null, text: first },
          { path: odd, before: null, text: 'name: "ü€"\n' },
        ]),
      );
      expect(written.id).toMatch(hash);
      if (written.link) expect(written.link).toContain(written.id);
      expect(await textOf('apps/web/compose.yaml')).toBe(first);
      expect(await textOf(odd, 'main')).toBe('name: "ü€"\n');
      expect(await textOf('apps/web/compose.yaml', written.id)).toBe(first);
      const files = await git<GitFile[]>('tree', { ref: 'main', path: 'apps/web' });
      expect(files).toEqual([
        { path: 'apps/web/compose.yaml', size: expect.any(Number), id: expect.stringMatching(hash) },
      ]);
      expect((await git<GitFile[]>('tree', { ref: 'main' })).map(({ path }) => path)).toContain(odd);
    });
    it('says that a file or branch does not exist', async () => {
      await expect(textOf('apps/none.yaml')).rejects.toMatchObject({ details: { status: 404 } });
      await expect(textOf('apps/web/compose.yaml', 'no-branch')).rejects.toMatchObject({ details: { status: 404 } });
      expect(await git<GitFile[]>('tree', { ref: 'main', path: 'apps/none' })).toEqual([]);
    });
    it('refuses when a file changed in the meantime', async () => {
      const late = [{ path: 'apps/web/compose.yaml', before: 'old\n', text: second }];
      expect(await write('main', late)).toMatchObject({ refused: 'changed' });
      expect(await write('labstead/late', late, 'main')).toMatchObject({ refused: 'changed' });
      const again = [{ path: 'apps/web/compose.yaml', before: null, text: second }];
      expect(await write('main', again)).toMatchObject({ refused: 'changed' });
      const gone = [{ path: 'apps/none.yaml', before: 'a: 1\n', text: null }];
      expect(await write('main', gone)).toMatchObject({ refused: 'changed' });
      expect(await textOf('apps/web/compose.yaml')).toBe(first);
    });
    it('keeps what somebody else pushed', async () => {
      await world.push({ 'apps/other.yaml': 'b: 1\n' });
      made(await write('main', [{ path: 'apps/web/compose.yaml', before: first, text: second }]));
      expect(await textOf('apps/other.yaml', 'main')).toBe('b: 1\n');
      await world.push({ 'apps/web/compose.yaml': first });
      expect(await write('main', [{ path: 'apps/web/compose.yaml', before: second, text: third }])).toMatchObject({
        refused: 'changed',
      });
      expect(await textOf('apps/web/compose.yaml', 'main')).toBe(first);
    });
    it('never fails hard when several commits arrive at the same moment', async () => {
      const attempt = async (index: number) => {
        for (let round = 1; round <= 12; round++) {
          const written = await write('main', [{ path: `race/${index}.yaml`, before: null, text: 'a: 1\n' }]);
          if ('id' in written) return;
          expect(written).toMatchObject({ refused: 'changed' });
        }
        throw new Error('Never got through');
      };
      await Promise.all([0, 1, 2, 3].map(attempt));
      expect(await git<GitFile[]>('tree', { ref: 'main', path: 'race' })).toHaveLength(4);
    });
    it('removes files', async () => {
      made(
        await write(
          'main',
          [0, 1].map((index) => ({ path: `race/${index}.yaml`, before: 'a: 1\n', text: null })),
        ),
      );
      expect((await git<GitFile[]>('tree', { ref: 'main', path: 'race' })).map(({ path }) => path)).toEqual([
        'race/2.yaml',
        'race/3.yaml',
      ]);
    });
    it('reads commits of a folder with their lines', async () => {
      const written = made(await write('main', [{ path: 'apps/web/compose.yaml', before: first, text: second }]));
      const all = await git<GitCommit[]>('commits', { ref: 'main', limit: 50 });
      const own = await git<GitCommit[]>('commits', { ref: 'main', path: 'apps/web', limit: 50 });
      expect(all.length).toBeGreaterThan(own.length);
      expect(own[0]).toMatchObject({ id: written.id, title: 'Change files', parent: expect.stringMatching(hash) });
      if (world.author) expect(own[0]!.author).toBe(world.author);
      expect(Math.abs(own[0]!.time - Date.now())).toBeLessThan(300_000);
      expect(all.some(({ author }) => author === 'Sam')).toBe(true);
      expect(await git<GitCommit[]>('commits', { ref: 'main', limit: 2 })).toHaveLength(2);
      expect(await git('commits', { ref: 'main', since: Date.now() + 3_600_000 })).toEqual([]);
      const diff = await git<string>('diff', { commit: written.id });
      expect(diff).toContain('--- a/apps/web/compose.yaml');
      expect(diff).toContain('+++ b/apps/web/compose.yaml');
      expect(diff).toContain('-    image: nginx:1.29.0 # keep');
      expect(diff).toContain('+    image: nginx:1.29.1 # keep');
    });
    it('makes a branch without touching the main one', async () => {
      const files = [{ path: 'apps/web/compose.yaml', before: second, text: third }];
      made(await write('labstead/change-1', files, 'main'));
      expect(await textOf('apps/web/compose.yaml', 'main')).toBe(second);
      expect(await textOf('apps/web/compose.yaml', 'labstead/change-1')).toBe(third);
    });

    describe.skipIf(!pulls)('pull requests', () => {
      const branchGone = async (branch: string) => {
        const status = await until(
          () =>
            textOf('apps/web/compose.yaml', branch).then(
              () => 200,
              (error) => error.details?.status,
            ),
          (found) => found === 404,
        );
        expect(status, branch).toBe(404);
      };
      const propose = (branch: string) =>
        git<{ id: string; link: string }>('pulls.propose', {
          ...{ branch, into: 'main', title: 'Update web to 1.30.0', text: 'Requested by Alex.' },
        });
      it('proposes, shows and merges', async () => {
        const pull = await propose('labstead/change-1');
        expect(pull.link).toMatch(/^https?:\/\//);
        expect(await git<GitPull>('pulls.pull', { id: pull.id })).toMatchObject({
          ...{ id: pull.id, title: 'Update web to 1.30.0', state: 'open', merges: 'yes' },
          ...{ branch: 'labstead/change-1', into: 'main' },
        });
        const { commit } = await git<{ commit: string }>('pulls.merge', { id: pull.id });
        expect(commit).toMatch(hash);
        expect(await textOf('apps/web/compose.yaml', 'main')).toBe(third);
        expect((await git<GitCommit[]>('commits', { ref: 'main', limit: 5 })).map(({ id }) => id)).toContain(commit);
        expect(await git<GitPull>('pulls.pull', { id: pull.id })).toMatchObject({ state: 'merged', commit });
        await branchGone('labstead/change-1');
      });
      it('sees a conflict, and closes', async () => {
        const files = [{ path: 'apps/web/compose.yaml', before: third, text: second }];
        made(await write('labstead/change-2', files, 'main'));
        const pull = await propose('labstead/change-2');
        await world.push({ 'apps/web/compose.yaml': first });
        const found = await until(
          () => git<GitPull>('pulls.pull', { id: pull.id }),
          ({ merges }) => merges === 'conflict',
        );
        expect(found.why).toBeTruthy();
        await expect(git('pulls.merge', { id: pull.id })).rejects.toThrow();
        await git('pulls.close', { id: pull.id });
        expect(await git<GitPull>('pulls.pull', { id: pull.id })).toMatchObject({ state: 'closed' });
        await branchGone('labstead/change-2');
      });
    });

    it('opens an empty repository', async () => {
      const found = await world.stage.call(
        ['git', 'find'],
        [{ address: world.emptyAddress ?? world.addresses[0]!.replace(world.repo, world.empty) }],
      );
      expect(found).toMatchObject({ repo: world.empty });
      await expect(on(world.stage, 'read', { repo: world.empty, path: 'a.yaml' })).rejects.toThrow();
      expect(await on(world.stage, 'commits', { repo: world.empty }).catch(() => [])).toEqual([]);
      const files = [{ path: 'apps/first.yaml', before: null, text: first }];
      const written = await on<GitWritten>(world.stage, 'commit', {
        repo: world.empty,
        branch: 'main',
        message: 'Start',
        files,
      });
      made(written);
      expect(await on(world.stage, 'read', { repo: world.empty, path: 'apps/first.yaml', ref: 'main' })).toBe(first);
    });
    it('reads a repository with many files', async () => {
      const files = Array.from({ length: many }, (_, index) => [`many/${index % 50}/${index}.yaml`, `a: ${index}\n`]);
      await world.push(Object.fromEntries(files));
      const folder = await until(
        () => git<GitFile[]>('tree', { ref: 'main', path: 'many/7' }),
        (list) => list.length > 0,
      );
      expect(folder).toHaveLength(many / 50);
      expect((await git<GitFile[]>('tree', { ref: 'main' })).length).toBeGreaterThanOrEqual(many);
      expect(await textOf('many/7/57.yaml', 'main')).toBe('a: 57\n');
    });
    it('says that a key only reads', async (context) => {
      if (!world.reader) return context.skip();
      const reader = world.reader;
      expect(await on(reader, 'find', { address: world.addresses[0]! })).toMatchObject({ writes: false });
      const files = [{ path: 'apps/no.yaml', before: null, text: first }];
      const written = await write('main', files, undefined, reader).catch((error: Error) => error);
      expect(written instanceof Error || 'refused' in written).toBe(true);
    });
    it('says when a branch is protected', async (context) => {
      if (!world.protect) return context.skip();
      await world.protect('main');
      expect(await write('main', [{ path: 'apps/late.yaml', before: null, text: 'c: 1\n' }])).toMatchObject({
        refused: 'protected',
      });
    });
    it('says that a key is wrong', async (context) => {
      if (!world.wrong) return context.skip();
      await expect(world.wrong.test()).rejects.toMatchObject({ code: 'login' });
    });
  });

const until = async <T>(ask: () => Promise<T>, good: (value: T) => boolean): Promise<T> => {
  for (let round = 1; ; round++) {
    const value = await ask();
    if (good(value) || round === 12) return value;
    await new Promise((done) => setTimeout(done, round * 100));
  }
};
