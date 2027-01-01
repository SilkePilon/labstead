import { setTimeout as pause } from 'node:timers/promises';

export async function waitFor<T>(
  label: string,
  seconds: number,
  probe: () => Promise<T | undefined | false>,
): Promise<T> {
  const end = Date.now() + seconds * 1000;
  let reason = '';
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value !== undefined && value !== false) return value;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    await pause(1000);
  }
  throw new Error(`${label} was not ready after ${seconds} seconds${reason ? `: ${reason}` : ''}`);
}

export async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: limit }, worker));
}
