import type { LogRow } from '@labstead/protocol';
import { noise, seedOf } from './noise.ts';

const SECOND = 1000;
const said = [
  'configuration loaded',
  'database connection established',
  'scheduled task finished in 1.4s',
  'cache refreshed',
  'health check passed',
  'session started for alex',
  'library scan finished, 3 new items',
];
const paths = [
  'GET /',
  'GET /api/status',
  'GET /api/items?limit=50',
  'POST /api/session',
  'GET /assets/app.js',
  'GET /healthz',
];
const dice = (n: number, seed: number) => noise(n * 7.3 + 0.5, seed);

function rowAt(n: number, time: number, seed: number, from: string | undefined, down: boolean): LogRow {
  const own = from ? { from } : {};
  const roll = dice(n, seed);
  if (down)
    return n % 4 === 3
      ? { time, ...own, level: 'error', text: '[healthcheck] startup check failed, exiting' }
      : {
          time,
          ...own,
          level: n % 4 ? 'warn' : 'info',
          text: n % 4 ? `[healthcheck] attempt ${n % 4} of 3 timed out after ${2 * (n % 4)}s` : 'starting',
        };
  if (roll > 0.82)
    return {
      time,
      ...own,
      level: 'error',
      text: 'Error: connect ETIMEDOUT 192.0.2.10:443\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16)\n    at Object.request (/app/server/fetch.js:48:11)\n    at async refresh (/app/server/jobs/library.js:112:5)',
    };
  if (roll > 0.74) return { time, ...own, level: 'warn', text: 'metadata provider timed out, retry 1 of 3' };
  if (roll > 0.38) {
    const [verb, path] = paths[Math.floor(dice(n, seed + 1) * paths.length)]!.split(' ');
    const slow = dice(n, seed + 2) > 0.7;
    return {
      time,
      ...own,
      level: 'info',
      text: `192.0.2.24 - - "${verb} ${path} HTTP/1.1" ${verb === 'POST' ? 201 : 200} 1834 ${Math.round(4 + dice(n, seed + 3) * (slow ? 620 : 46))}ms`,
    };
  }
  return {
    time,
    ...own,
    level: roll < 0.06 ? 'debug' : 'info',
    text: said[Math.floor(dice(n, seed + 4) * said.length)]!,
  };
}
export function logsOf(
  app: string,
  parts: string[],
  down: boolean,
  { since, until, lines, search }: { since: number; until: number; lines: number; search?: string },
): LogRow[] {
  const rows: LogRow[] = [];
  const wanted = search?.toLowerCase();
  const several = parts.length > 1;
  for (let n = Math.floor(until / (9 * SECOND)); (n + 1) * 9 * SECOND >= since && rows.length < lines; n--) {
    const seed = seedOf(app);
    if (!down && n % 2 && dice(n, seed + 9) < 0.5) continue;
    const time = n * 9 * SECOND + Math.floor(dice(n, seed + 5) * 8 * SECOND);
    if (time > until || time < since) continue;
    const row = rowAt(n, time, seed, several ? parts[Math.floor(dice(n, seed + 6) * parts.length)] : undefined, down);
    if (!wanted || row.text.toLowerCase().includes(wanted)) rows.push(row);
  }
  return rows.reverse();
}
