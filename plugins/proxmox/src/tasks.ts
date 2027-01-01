import { HostError, type Query } from '@labstead/sdk';
import { read } from './api.ts';
import type { ProxmoxLab } from './options.ts';

interface Status {
  status: 'running' | 'stopped';
  exitstatus?: string;
}
interface Line {
  n: number;
  t: string;
}

const PAGE = 500;
const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /;
const SILENT = /^(no content|TASK OK|)$/;
const moved = /\((\d+(?:\.\d+)?)%\)/;

export const taskPath = (upid: string) => `/nodes/${upid.split(':')[1]}/tasks/${encodeURIComponent(upid)}`;
export const isTask = (answer: unknown): answer is string => typeof answer === 'string' && answer.startsWith('UPID:');
export const isGood = (status: string | undefined) => status === 'OK' || /^WARNINGS/.test(status ?? '');

export function tellSteps(lab: ProxmoxLab, lines: string[]): void {
  const plain = lines
    .map((line) => line.replace(STAMP, '').trim())
    .filter((line) => !SILENT.test(line) && !line.startsWith('TASK '));
  for (const [index, line] of plain.entries()) {
    const done = moved.exec(line)?.[1];
    const followed = moved.test(plain[index + 1] ?? '');
    if (done !== undefined && followed) continue;
    lab.print(line);
    lab.step(line, done === undefined ? undefined : Number(done));
  }
}

const passing = new Set(['timeout', 'connect', 'refused', 'limit', 'stopped']);
const MOST_SILENCE = 3 * 60_000;

async function keepReading<T>(lab: ProxmoxLab, path: string, query?: Query): Promise<T> {
  const deadline = Date.now() + MOST_SILENCE;
  for (;;) {
    try {
      return await read<T>(lab, path, query);
    } catch (error) {
      lab.signal.throwIfAborted();
      if (!(error instanceof HostError) || !passing.has(error.code) || Date.now() > deadline) throw error;
      await lab.sleep('3s');
    }
  }
}

export async function follow(lab: ProxmoxLab, upid: unknown, tells = true): Promise<void> {
  if (!isTask(upid)) return;
  const path = taskPath(upid);
  let seen = 0;
  for (;;) {
    const { status, exitstatus } = await keepReading<Status>(lab, `${path}/status`);
    const lines = await keepReading<Line[]>(lab, `${path}/log`, { start: seen, limit: PAGE });
    const fresh = lines.filter(({ n, t }) => n > seen && t !== 'no content');
    if (tells)
      tellSteps(
        lab,
        fresh.map(({ t }) => t),
      );
    seen = fresh.at(-1)?.n ?? seen;
    if (status === 'stopped' && fresh.length < PAGE) {
      if (isGood(exitstatus)) return;
      throw new HostError('service', exitstatus ?? 'The task stopped without a result');
    }
    await lab.sleep('1s');
  }
}
