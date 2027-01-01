import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { Hands, Said } from '../../src/updates/move/hands.ts';

const execute = promisify(execFile);
export const docker = async (...args: string[]) =>
  (await execute('docker', args, { maxBuffer: 2 ** 28 })).stdout.trim();
export const hasImages = (...images: string[]) => {
  try {
    execFileSync('docker', ['image', 'inspect', ...images], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
export const within = (
  container: string,
  command: string,
  env: Record<string, string> = {},
  input = '',
): Promise<Said> =>
  new Promise((done) => {
    const names = Object.keys(env).flatMap((name) => ['-e', name]);
    const child = spawn('docker', ['exec', '-i', ...names, container, 'sh', '-c', command], {
      env: { ...process.env, ...env },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (part) => {
      out += part;
    });
    child.stderr.on('data', (part) => {
      err += part;
    });
    child.on('close', (code) => done({ code: code ?? 1, out, err }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });

export const handsFor = (part: string): Hands & { said: string[] } => {
  const near = `${part}-beside`;
  const said: string[] = [];
  return {
    said,
    async inside(command, { env, input } = {}) {
      const answer = await within(part, command, env, input);
      if (answer.code) said.push(answer.err);
      return answer;
    },
    async beside(command, { env, input } = {}) {
      const answer = await within(near, command, env, input);
      if (answer.code) said.push(answer.err);
      return answer;
    },
    async open(image) {
      await docker('rm', '-f', near).catch(() => undefined);
      const [details] = JSON.parse(await docker('inspect', part));
      const env = (details.Config.Env as string[])
        .filter((line) => /^(POSTGRES|MARIADB|MYSQL)_/.test(line))
        .flatMap((line) => ['-e', line]);
      await docker(
        'run',
        '-d',
        '--name',
        near,
        '--volumes-from',
        part,
        ...env,
        '--memory',
        '400m',
        '--entrypoint',
        'sh',
        image,
        '-c',
        'sleep 3600',
      );
      return { host: details.NetworkSettings.Networks.bridge.IPAddress };
    },
    async close() {
      await docker('rm', '-f', near).catch(() => undefined);
    },
  };
};
