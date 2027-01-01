import { Problem } from '../problem.ts';

interface Window {
  count: number;
  until: number;
}
const spoken = (seconds: number) => (seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`);

export const createLimits = (now: () => number = Date.now) => {
  const windows = new Map<string, Window>();
  const fresh = (key: string, span: number) => {
    const time = now();
    const known = windows.get(key);
    if (known && known.until > time) return known;
    if (windows.size > 5000) for (const [old, { until }] of windows) if (until <= time) windows.delete(old);
    if (windows.size > 20_000) windows.clear();
    const window = { count: 0, until: time + span };
    windows.set(key, window);
    return window;
  };
  return {
    take(key: string, most: number, span: number) {
      const window = fresh(key, span);
      if (window.count >= most) {
        const seconds = Math.max(1, Math.ceil((window.until - now()) / 1000));
        throw new Problem(429, 'limit', `Too many attempts. Try again in ${spoken(seconds)}`, { retryAfter: seconds });
      }
      window.count++;
    },
    clear(key: string) {
      windows.delete(key);
    },
  };
};
export type Limits = ReturnType<typeof createLimits>;
