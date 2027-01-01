import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIB, manifest, world } from './world.ts';

let root: string;
let now: ReturnType<typeof world> | undefined;
const git = (folder: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Alex', '-c', 'user.email=alex@example.com', ...args], {
    cwd: folder,
    encoding: 'utf8',
  }).trim();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'labstead checkout '));
});
afterEach(() => {
  now?.stop();
  rmSync(root, { recursive: true, force: true });
});

const stacks = (remote?: string) => {
  const folder = join(root, "it's stacks");
  mkdirSync(join(folder, 'web'), { recursive: true });
  const path = join(folder, 'web/compose.yaml');
  writeFileSync(path, manifest('web'));
  git(folder, 'init', '-q', '-b', 'main');
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', 'first');
  if (remote) git(folder, 'remote', 'add', 'origin', remote);
  return { folder, path };
};
const onDisk = (made: ReturnType<typeof world>, path: string) =>
  made.core.answer('setup.apply', ({ files }: { files: { after: string }[] }) => writeFileSync(path, files[0]!.after));

describe('compose files in a git checkout on the machine', () => {
  it('commits on the machine when no git plugin knows the remote', async () => {
    const { folder, path } = stacks();
    now = world({ web: { path } });
    onDisk(now, path);
    now.setting('commit');
    expect(await now.call('apps.setup', { id: 'web' })).toMatchObject({ way: 'direct' });
    const task = await now.finish(await now.call('apps.apply', { id: 'web', change: { memory: 256 * MIB } }));
    expect(task).toMatchObject({ state: 'done' });
    expect(git(folder, 'log', '-1', '--format=%s|%an')).toBe('Change memory of Web|Alex');
    expect(git(folder, 'status', '--porcelain')).toBe('');
  });

  it('leaves git alone when changes are saved directly', async () => {
    const { folder, path } = stacks();
    now = world({ web: { path } });
    onDisk(now, path);
    await now.finish(await now.call('apps.apply', { id: 'web', change: { memory: 256 * MIB } }));
    expect(git(folder, 'log', '--format=%s')).toBe('first');
    expect(git(folder, 'status', '--porcelain')).toContain('web/compose.yaml');
  });

  it('commits to the git host and pulls on the machine', async () => {
    const bare = join(root, 'homelab.git');
    const address = 'https://git.example.com/alex/homelab.git';
    const { folder, path } = stacks(address);
    git(root, 'clone', '-q', '--bare', folder, bare);
    git(folder, 'config', `url.${bare}.insteadOf`, address);
    git(folder, 'push', '-q', '-u', 'origin', 'main');
    now = world({ web: { path } });
    const host = now.git;
    host.push('first', { 'web/compose.yaml': manifest('web') });
    const commit = host.answers.commit!;
    host.answers.commit = (args) => {
      const made = commit(args);
      const clone = join(root, 'clone');
      git(root, 'clone', '-q', bare, clone);
      writeFileSync(join(clone, 'web/compose.yaml'), host.files()['web/compose.yaml']!);
      git(clone, 'commit', '-q', '-a', '-m', 'from the host');
      git(clone, 'push', '-q');
      return made;
    };
    now.setting('commit');
    expect(await now.call('apps.setup', { id: 'web' })).toMatchObject({ way: 'commit' });
    const task = await now.finish(await now.call('apps.apply', { id: 'web', change: { memory: 256 * MIB } }));
    expect(task).toMatchObject({ state: 'done' });
    expect(readFileSync(path, 'utf8')).toBe(manifest('web', { memory: 256 }));
    expect(git(folder, 'log', '-1', '--format=%s')).toBe('from the host');
    writeFileSync(path, `${manifest('web', { memory: 256 })}# by hand\n`);
    now.files.set(path, readFileSync(path, 'utf8'));
    await expect(now.call('apps.plan', { id: 'web', change: { memory: 64 * MIB } })).rejects.toThrow(
      'not in alex/homelab',
    );
  });
});
