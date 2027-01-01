import { type Health, type Pool, some } from './facts.ts';
import { linesOf, type Sections } from './rounds.ts';

const states: Record<string, Health> = {
  ONLINE: 'healthy',
  DEGRADED: 'degraded',
  FAULTED: 'failed',
  UNAVAIL: 'failed',
  SUSPENDED: 'failed',
  REMOVED: 'failed',
  OFFLINE: 'failed',
};
const layouts: [RegExp, string][] = [
  [/^mirror/, 'Mirror'],
  [/^raidz1/, 'RAIDZ1'],
  [/^raidz2/, 'RAIDZ2'],
  [/^raidz3/, 'RAIDZ3'],
  [/^draid/, 'dRAID'],
];

interface Status {
  layout?: string;
  disks: string[];
  errors: number;
  problem?: string;
  progress?: number;
  checkedAt?: number;
  rebuilding: boolean;
}

function readStatus(lines: string[]): Map<string, Status> {
  const found = new Map<string, Status>();
  let status: Status | undefined;
  let pool = '';
  let inTable = false;
  for (const line of lines) {
    const named = /^\s*pool: (.+)$/.exec(line)?.[1];
    if (named) {
      pool = named;
      status = { disks: [], errors: 0, rebuilding: false };
      found.set(pool, status);
      inTable = false;
      continue;
    }
    if (!status) continue;
    const scan = /^\s*scan: (.*)$/.exec(line)?.[1];
    if (scan) {
      status.rebuilding = /^resilver in progress/.test(scan);
      const done = /(?:repaired|resilvered) .* on (.+)$/.exec(scan)?.[1];
      const time = done ? Date.parse(`${done} UTC`) : Number.NaN;
      if (/^scrub/.test(scan) && Number.isFinite(time)) status.checkedAt = time;
    }
    const progress = /([\d.]+)% done/.exec(line)?.[1];
    if (progress) status.progress = Number(progress);
    if (/^\s+NAME\s+STATE/.test(line)) {
      inTable = true;
      continue;
    }
    if (/^errors:/.test(line)) inTable = false;
    if (!inTable) continue;
    const [, name = '', state = '', read, write, sums] =
      /^\s+(\S+)\s+([A-Z]+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line) ?? [];
    if (!name || name === pool) continue;
    const layout = layouts.find(([pattern]) => pattern.test(name));
    if (layout) {
      status.layout ??= layout[1];
      continue;
    }
    status.disks.push(name);
    status.errors += [read, write, sums].reduce((total, text) => total + (Number.parseFloat(text!) || 0), 0);
    if (state !== 'ONLINE' && state !== 'AVAIL') status.problem ??= `${name} is ${state.toLowerCase()}`;
  }
  return found;
}

const plainDisk = (name: string) => name.replace(/^.*\//, '').replace(/-part\d+$/, '');

export function readZfs(sections: Sections, diskOf: (name: string) => string): Pool[] {
  const status = readStatus(linesOf(sections, 'zstatus'));
  const room = new Map(
    linesOf(sections, 'zfs').map((line) => {
      const [name = '', used, free] = line.split('\t');
      return [name, { used: Number(used), size: Number(used) + Number(free) }];
    }),
  );
  return linesOf(sections, 'zpool').flatMap((line) => {
    const [name, size, used, health = ''] = line.split('\t');
    if (!name || !size) return [];
    const more = status.get(name);
    return some<Pool>({
      name,
      apart: true,
      state: more?.rebuilding ? 'rebuilding' : (states[health] ?? 'degraded'),
      used: Number(used),
      size: Number(size),
      ...room.get(name),
      layout: more?.layout ?? (more && more.disks.length > 1 ? 'Stripe' : 'Single'),
      disks: (more?.disks ?? []).map((disk) => diskOf(plainDisk(disk))),
      progress: more?.progress,
      checkedAt: more?.checkedAt,
      errors: more?.errors,
      problem: more?.problem ?? (states[health] === 'healthy' ? undefined : `The pool is ${health.toLowerCase()}`),
    });
  });
}
