import { hashOf } from './time.ts';

const MOST_AT_ONCE = 12;
const LONGEST_SLEEP = 60_000;

interface Job {
  due: number;
  run: () => Promise<void>;
}

export const createSchedule = ({ now = Date.now, most = MOST_AT_ONCE }: { now?: () => number; most?: number } = {}) => {
  const jobs = new Map<string, Job>();
  const running = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  const wake = () => {
    clearTimeout(timer);
    if (closed || running.size >= most) return;
    let next = Number.POSITIVE_INFINITY;
    for (const [key, { due }] of jobs) if (!running.has(key) && due < next) next = due;
    if (next === Number.POSITIVE_INFINITY) return;
    timer = setTimeout(tick, Math.min(LONGEST_SLEEP, Math.max(0, next - now())));
    timer.unref();
  };
  const tick = () => {
    const ready = [...jobs].filter(([key, { due }]) => !running.has(key) && due <= now());
    ready.sort(([, a], [, b]) => a.due - b.due);
    for (const [key, { run }] of ready) {
      if (running.size >= most) break;
      jobs.delete(key);
      running.add(key);
      void run().finally(() => {
        running.delete(key);
        wake();
      });
    }
    wake();
  };
  return {
    at(key: string, due: number, run: () => Promise<void>) {
      if (closed) return;
      jobs.set(key, { due, run });
      wake();
    },
    has: (key: string) => jobs.has(key),
    isRunning: (key: string) => running.has(key),
    drop(prefix: string) {
      for (const key of jobs.keys()) if (key.startsWith(prefix)) jobs.delete(key);
      wake();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      jobs.clear();
    },
  };
};
export type Schedule = ReturnType<typeof createSchedule>;

export const spread = (key: string, from: number, interval: number) => {
  const phase = hashOf(key) % interval;
  const earliest = from + interval * 0.75;
  return earliest + ((((phase - earliest) % interval) + interval) % interval);
};
