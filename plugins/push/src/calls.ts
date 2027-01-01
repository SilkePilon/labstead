import type { Any } from '../../_notify/message.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const intervals = {
  '1m': '1 minute',
  '5m': '5 minutes',
  '15m': '15 minutes',
  '30m': '30 minutes',
  '1h': '1 hour',
  '6h': '6 hours',
  '12h': '12 hours',
  '1d': '1 day',
  '1w': '1 week',
  '30d': '30 days',
} as const;
const lengths: Record<string, number> = { m: MINUTE, h: HOUR, d: DAY, w: 7 * DAY };
export const lengthOf = (text: string) => Number.parseInt(text, 10) * (lengths[text.slice(-1)] ?? MINUTE);
export const graceOf = (every: number) => Math.min(HOUR, Math.max(MINUTE, every / 10));

export interface Job {
  since: number;
  created: number;
  last?: number;
  started?: number;
  took?: number;
  failed?: string;
  paused?: boolean;
}
const KEY = 'job';
export const readJob = async (lab: Any): Promise<Job> => {
  const kept = await lab.keep.get<Job>(KEY);
  if (kept) return kept;
  const now = Date.now();
  const job = { since: now, created: now };
  await lab.keep.set(KEY, job);
  return job;
};
export const saveJob = (lab: Any, job: Job) => lab.keep.set(KEY, job);

export type Call = { what: 'start' } | { what: 'done'; took?: number } | { what: 'failed'; why: string };
const short = (text: string | undefined) => text?.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined;
export function readCall(path: string, query: Record<string, string>, body = ''): Call | undefined {
  const word = path.replace(/^\/+|\/+$/g, '').toLowerCase();
  const why = short(query.msg) ?? short(body);
  if (word === 'start') return { what: 'start' };
  const code = /^\d{1,3}$/.test(word) ? Number(word) : undefined;
  if (word !== '' && word !== 'fail' && code === undefined) return undefined;
  if (word === 'fail' || query.status?.toLowerCase() === 'down')
    return { what: 'failed', why: why ?? 'The job failed' };
  if (code) return { what: 'failed', why: why ?? `Exit code ${code}` };
  const ping = Number(query.ping);
  return { what: 'done', ...(query.ping && ping >= 0 && { took: ping }) };
}

export function applyCall(job: Job, call: Call, now: number): Job {
  if (call.what === 'start') return { ...job, started: now };
  const { started, ...rest } = job;
  const took = call.what === 'done' && call.took !== undefined ? call.took : started ? now - started : undefined;
  const failed = call.what === 'failed' ? call.why : undefined;
  const changed = Boolean(failed) !== Boolean(job.failed) || job.last === undefined;
  return { ...rest, last: now, took, failed, since: changed ? now : job.since };
}

const spanText = (time: number) => {
  const [amount, unit] =
    time >= 2 * DAY ? [time / DAY, 'days'] : time >= 2 * HOUR ? [time / HOUR, 'hours'] : [time / MINUTE, 'minutes'];
  return `${Math.round(amount)} ${unit}`;
};

export function stateOf(job: Job, every: number, now: number) {
  const due = (job.last ?? job.created) + every + graceOf(every);
  const late = now > due;
  const state = job.paused ? 'stopped' : job.failed || late ? 'down' : job.last ? 'running' : 'starting';
  const problem =
    state !== 'down' ? undefined : late ? `No call for ${spanText(now - (job.last ?? job.created))}` : job.failed;
  return {
    state: state as 'stopped' | 'down' | 'running' | 'starting',
    since: late && !job.paused ? due : job.since,
    up: state === 'down' ? 0 : 100,
    ...(problem && { problem }),
    ...(job.took !== undefined && { responseTime: job.took }),
    ...(job.last !== undefined && { checkedAt: job.last }),
  };
}
