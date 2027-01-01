import { type ChildProcess, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { root } from '../lib/paths.ts';
import { type Color, line, paint } from '../lib/print.ts';

const PATIENCE_MS = 8000;

export interface Started {
  name: string;
  ended: Promise<number | null>;
  stop(): Promise<void>;
}

export const say = (name: string, color: Color, text: string) => line(`${paint(color, name.padEnd(8))} ${text}`);

const signal = (child: ChildProcess, name: NodeJS.Signals) => {
  try {
    process.kill(-child.pid!, name);
  } catch {
    child.kill(name);
  }
};

export const start = (
  name: string,
  color: Color,
  command: string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): Started => {
  const child = spawn(command[0]!, command.slice(1), {
    cwd: options.cwd ?? root,
    env: { ...process.env, ...(process.stdout.isTTY ? { FORCE_COLOR: '1' } : { NO_COLOR: '1' }), ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  for (const input of [child.stdout, child.stderr]) {
    createInterface({ input }).on('line', (text) => {
      if (text.trim()) say(name, color, text);
    });
  }
  const ended = new Promise<number | null>((resolve) => {
    child.on('error', (error) => {
      say(name, 'red', error.message);
      resolve(1);
    });
    child.on('exit', (code) => resolve(code));
  });
  return {
    name,
    ended,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      signal(child, 'SIGTERM');
      const timer = setTimeout(() => signal(child, 'SIGKILL'), PATIENCE_MS);
      await ended;
      clearTimeout(timer);
    },
  };
};
