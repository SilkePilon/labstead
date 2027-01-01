import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { HostError } from '@labstead/sdk/runtime';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runGit } from '../../src/host/repo/program.ts';
import { relay } from '../../src/host/repo/relay.ts';
import { Store } from '../../src/host/repo/store.ts';

const run = promisify(execFile);
const signal = new AbortController().signal;
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'labstead-repo-test-'));
});
afterAll(() => rm(root, { recursive: true, force: true }));

const ask = (url: string, method = 'GET') =>
  new Promise<number>((done, fail) => {
    request(url, { method }, (answer) => {
      answer.resume();
      done(answer.statusCode ?? 0);
    })
      .on('error', fail)
      .end();
  });

describe('The program git', () => {
  it('speaks no protocol but its own two, and asks nobody for a password', async () => {
    const copy = await new Store(join(root, 'copies')).copy('a', 'home');
    const elsewhere = join(root, 'elsewhere.git');
    await run('git', ['init', '-q', '--bare', elsewhere]);
    for (const remote of [
      `file://${elsewhere}`,
      elsewhere,
      'https://git.example.com/a.git',
      'ssh://git@127.0.0.1/a',
      `ext::sh -c touch% ${root}/hit`,
    ]) {
      const { code, err } = await runGit(['ls-remote', 'origin'], { folder: copy.folder, signal, remote });
      expect(code, remote).not.toBe(0);
      expect(err, remote).toMatch(/not allowed/);
    }
    expect(existsSync(join(root, 'hit'))).toBe(false);
  });
  it('runs no hooks and reads no settings of the machine', async () => {
    const copy = await new Store(join(root, 'hooked')).copy('a', 'home');
    await mkdir(join(copy.folder, 'hooks'), { recursive: true });
    const hook = join(copy.folder, 'hooks', 'reference-transaction');
    await writeFile(hook, `#!/bin/sh\ntouch ${root}/ran\n`);
    await chmod(hook, 0o755);
    const person = { name: 'Alex', email: 'alex@example.com' };
    const tree = (await runGit(['mktree'], { folder: copy.folder, signal, input: '' })).out.toString().trim();
    const made = await runGit(['commit-tree', tree, '-m', 'x'], { folder: copy.folder, signal, person });
    const { code } = await runGit(['update-ref', 'refs/heads/main', made.out.toString().trim()], {
      folder: copy.folder,
      signal,
    });
    expect(code).toBe(0);
    expect(existsSync(join(root, 'ran'))).toBe(false);
    const { out } = await runGit(['config', '--list', '--show-scope'], { folder: copy.folder, signal });
    expect(out.toString()).not.toMatch(/^(system|global)/m);
  });
  it('stops when it has to', async () => {
    const copy = await new Store(join(root, 'stopped')).copy('a', 'home');
    const stop = new AbortController();
    const waiting = runGit(['hash-object', '--stdin-paths'], {
      folder: copy.folder,
      signal: AbortSignal.any([stop.signal]),
    });
    stop.abort(new HostError('stopped'));
    await expect(waiting).rejects.toMatchObject({ code: 'stopped' });
  });
});

describe('The relay', () => {
  it('only passes what git needs, and only for an open passage', async () => {
    const asked: string[] = [];
    const remote = {
      kind: 'web' as const,
      async ask({ method, path }: { method: string; path: string }) {
        asked.push(`${method} ${path}`);
        return { status: 200, body: Readable.from([Buffer.from('ok')]) };
      },
    };
    const passage = await relay.open(remote, false);
    const { address } = passage;
    expect(new URL(address).hostname).toBe('127.0.0.1');
    expect(await ask(`${address}/info/refs?service=git-upload-pack`)).toBe(200);
    for (const [path, method] of [
      ['/info/refs?service=git-receive-pack'],
      ['/git-receive-pack', 'POST'],
      ['/api/v1/user'],
      ['/objects/../../api'],
      ['/git-upload-pack', 'DELETE'],
    ] as [string, string?][])
      expect(await ask(address + path, method), path).toBe(404);
    expect(await ask(`${address.slice(0, -4)}0000/HEAD`)).toBe(404);
    passage.close();
    expect(await ask(`${address}/HEAD`)).toBe(404);
    expect(asked).toEqual(['GET /info/refs?service=git-upload-pack']);
  });
  it('keeps the reason of a refusal', async () => {
    const remote = {
      kind: 'web' as const,
      async ask(): Promise<never> {
        throw new HostError('certificate', 'The certificate changed');
      },
    };
    const passage = await relay.open(remote, false);
    expect(await ask(`${passage.address}/HEAD`)).toBe(502);
    expect(passage.fault).toMatchObject({ code: 'certificate' });
    passage.close();
  });
});

describe('Copies of repositories', () => {
  it('stay apart per connection and go with it', async () => {
    const folder = join(root, 'apart');
    const store = new Store(folder);
    const [one, other] = [await store.copy('a', 'home'), await store.copy('b', 'home')];
    expect(one.folder).not.toBe(other.folder);
    await store.drop('a');
    expect(existsSync(one.folder)).toBe(false);
    expect(existsSync(other.folder)).toBe(true);
    expect(await readdir(folder)).toHaveLength(1);
  });
});
