import { onTestFinished } from 'vitest';
import {
  type Box,
  type Boxes,
  type BoxesOptions,
  createBoxes,
  type HostCall,
  type LogLine,
  type OpenOptions,
} from '../src/index.ts';

export interface Bench {
  boxes: Boxes;
  logs: LogLine[];
  calls: HostCall[];
  open(code: string, options?: Partial<OpenOptions>): Promise<Box>;
}

export function bench(
  onHostCall: BoxesOptions['onHostCall'] = async () => null,
  extra: Partial<BoxesOptions> = {},
): Bench {
  const logs: LogLine[] = [];
  const calls: HostCall[] = [];
  const boxes = createBoxes({
    onHostCall: (call) => {
      calls.push(call);
      return onHostCall(call);
    },
    onLog: (line) => logs.push(line),
    ...extra,
  });
  onTestFinished(() => boxes.close());
  return { boxes, logs, calls, open: (code, options) => boxes.open({ plugin: 'demo', code, ...options }) };
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function failure(work: Promise<unknown>): Promise<Error & { code?: string; details?: unknown }> {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected a failure');
}

export const neverUntil = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
  );
