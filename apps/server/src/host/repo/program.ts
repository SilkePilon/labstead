import { spawn } from 'node:child_process';
import { HostError } from '@labstead/sdk/runtime';
import { stopReason } from '../faults.ts';
import { LARGEST_ANSWER } from '../limits.ts';

export interface Ran {
  code: number;
  out: Buffer;
  err: string;
}
export interface RunOptions {
  folder: string;
  signal: AbortSignal;
  input?: string | Uint8Array;
  remote?: string;
  index?: string;
  person?: { name: string; email: string };
}

const settings: Record<string, string> = {
  'core.hooksPath': '/dev/null',
  'core.fsmonitor': 'false',
  'core.bigFileThreshold': '8m',
  'core.deltaBaseCacheLimit': '16m',
  'credential.helper': '',
  'gc.auto': '0',
  'maintenance.auto': 'false',
  'pack.threads': '1',
  'pack.windowMemory': '32m',
  'commit.gpgSign': 'false',
  'push.gpgSign': 'false',
  'protocol.allow': 'never',
  'protocol.http.allow': 'always',
  'protocol.git.allow': 'always',
  'http.followRedirects': 'false',
  'submodule.recurse': 'false',
  'fetch.recurseSubmodules': 'false',
  'safe.bareRepository': 'all',
  'advice.detachedHead': 'false',
};

const environment = ({ folder, remote, index, person }: RunOptions): NodeJS.ProcessEnv => {
  const own = { ...settings, 'safe.directory': folder, ...(remote ? { 'remote.origin.url': remote } : {}) };
  return {
    PATH: process.env.PATH,
    HOME: '/nonexistent',
    LC_ALL: 'C',
    GIT_DIR: folder,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_COUNT: String(Object.keys(own).length),
    ...Object.fromEntries(
      Object.entries(own).flatMap(([name, value], at) => [
        [`GIT_CONFIG_KEY_${at}`, name],
        [`GIT_CONFIG_VALUE_${at}`, value],
      ]),
    ),
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: 'false',
    GIT_ALLOW_PROTOCOL: 'http:git',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_OPTIONAL_LOCKS: '0',
    ...(index ? { GIT_INDEX_FILE: index } : {}),
    ...(person
      ? {
          GIT_AUTHOR_NAME: person.name,
          GIT_AUTHOR_EMAIL: person.email,
          GIT_COMMITTER_NAME: person.name,
          GIT_COMMITTER_EMAIL: person.email,
        }
      : {}),
  };
};

export const runGit = (args: string[], options: RunOptions): Promise<Ran> =>
  new Promise((resolve, reject) => {
    const { signal, input } = options;
    if (signal.aborted) return reject(stopReason(signal));
    const child = spawn('git', args, { env: environment(options), stdio: 'pipe', cwd: '/' });
    const out: Buffer[] = [];
    let err = '';
    let size = 0;
    let fault: HostError | undefined;
    const stop = () => {
      fault = stopReason(signal);
      child.kill('SIGKILL');
    };
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= LARGEST_ANSWER) out.push(chunk);
      else {
        fault = new HostError('large', `The answer is larger than ${LARGEST_ANSWER / 2 ** 20} MB`);
        child.kill('SIGKILL');
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      err = (err + chunk.toString()).slice(-4000);
    });
    child.stdin.on('error', () => {});
    child.on('error', (error: NodeJS.ErrnoException) => {
      signal.removeEventListener('abort', stop);
      reject(
        error.code === 'ENOENT'
          ? new HostError('missing', 'The program git is not installed where this site runs')
          : new HostError('connect', `git does not start (${error.code ?? error.message})`),
      );
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (fault) reject(fault);
      else resolve({ code: code ?? 1, out: Buffer.concat(out), err });
    });
    child.stdin.end(input);
  });
