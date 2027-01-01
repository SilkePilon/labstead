import { access, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheDir } from './paths.ts';
import { attempt, type RunResult, run } from './shell.ts';

const folder = join(cacheDir, 'ssh');
export const keyFile = join(folder, 'id_ed25519');

export async function ensureKey(): Promise<string> {
  try {
    await access(keyFile);
  } catch {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'labstead-lab', '-f', keyFile]);
  }
  return (await readFile(`${keyFile}.pub`, 'utf8')).trim();
}

export function ssh(user: string, port: number, command: string, seconds = 60): Promise<RunResult> {
  return attempt(
    'ssh',
    [
      '-F',
      '/dev/null',
      '-i',
      keyFile,
      '-p',
      String(port),
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=5',
      '-o',
      'LogLevel=ERROR',
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      'UserKnownHostsFile=/dev/null',
      `${user}@127.0.0.1`,
      command,
    ],
    { seconds },
  );
}
