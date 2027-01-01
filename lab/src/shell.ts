import { spawn } from 'node:child_process';

export type RunOptions = {
  input?: string | Buffer;
  env?: Record<string, string>;
  cwd?: string;
  seconds?: number;
  show?: boolean;
};

export type RunResult = { code: number; stdout: string; stderr: string };

export function attempt(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      timeout: (options.seconds ?? 300) * 1000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (options.show) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (options.show) process.stderr.write(chunk);
    });
    child.on('error', fail);
    child.on('close', (code) => done({ code: code ?? 124, stdout, stderr }));
    child.stdin.on('error', () => {});
    child.stdin.end(options.input);
  });
}

export async function run(command: string, args: string[], options: RunOptions = {}): Promise<string> {
  const result = await attempt(command, args, options);
  if (result.code !== 0) {
    const reason = (result.stderr || result.stdout).trim().split('\n').slice(-8).join('\n');
    throw new Error(`${command} ${args.slice(0, 2).join(' ')} failed with code ${result.code}\n${reason}`);
  }
  return result.stdout.trim();
}

export const docker = (args: string[], options?: RunOptions) => run('docker', args, options);
