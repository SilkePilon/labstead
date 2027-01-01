import type { Draft, job } from '@labstead/sdk';
import type { Snapshot } from '../live/cluster.ts';
import type { Job } from '../live/types.ts';
import { isApp } from './apps.ts';
import { everyOf, nextRun, offsetOf, readRule } from './cron.ts';
import type { Grouped } from './groups.ts';
import { jobOwner } from './units.ts';
import { problemOf, titleOf } from './words.ts';

const DAY = 86_400_000;
type JobDraft = Draft<typeof job>;

const tookOf = ({ started, ended }: Job) => (started && ended && ended >= started ? ended - started : undefined);

const reasons: [RegExp, string][] = [
  [/backoff limit|BackoffLimitExceeded/i, 'Failed after every attempt'],
  [/deadline/i, 'Time limit reached'],
];

export function readJobs(snapshot: Snapshot, grouped: Grouped, now: number): JobDraft[] {
  const runs = Map.groupBy(snapshot.jobs, (one) => `${one.space}/${jobOwner(one) ?? ''}`);
  const podsOf = Map.groupBy(
    snapshot.pods.filter(({ owner }) => owner?.kind === 'Job'),
    ({ owner }) => owner!.uid,
  );
  const problemFor = (one: Job): string | undefined => {
    const problem = (podsOf.get(one.id) ?? []).map((pod) => problemOf(pod, now)).find(Boolean);
    return problem ?? reasons.find(([test]) => test.test(one.problem ?? ''))?.[1] ?? one.problem;
  };
  const describe = (list: Job[]) => {
    const sorted = [...list].sort((a, b) => (b.started ?? b.created ?? 0) - (a.started ?? a.created ?? 0));
    const done = sorted.filter(({ result }) => result);
    const running = sorted.find(({ result, active, suspended }) => !result && (active > 0 || !suspended));
    return { last: done[0], running, done };
  };

  const here = -new Date(now).getTimezoneOffset() * 60_000;
  const scheduled = snapshot.cronJobs.map((cron): JobDraft => {
    const { last, running, done } = describe(runs.get(`${cron.space}/${cron.name}`) ?? []);
    const rule = readRule(cron.schedule);
    const offset = rule && offsetOf(rule, cron.zone, cron.lastAt, here);
    const next = rule && offset !== undefined && !cron.suspended ? nextRun(rule, now + offset) : undefined;
    const group = grouped.byUnit.get(`CronJob/${cron.space}/${cron.name}`);
    const stuck = running && problemFor(running);
    const every = rule && everyOf(rule, now);
    return {
      id: `${cron.space}/${cron.name}`,
      name: titleOf(cron.name),
      app: group && isApp(group) ? group.id : undefined,
      state: running ? 'running' : last ? last.result! : 'scheduled',
      enabled: !cron.suspended,
      ...(every ? { every } : { schedule: cron.schedule }),
      nextAt: next === undefined ? undefined : next - offset!,
      lastAt: last?.started ?? cron.lastAt,
      took: last && tookOf(last),
      problem: stuck ?? (last?.result === 'failed' ? problemFor(last) : undefined),
      ...(running ? {} : { cannot: ['stop'] }),
      runs: done
        .slice(0, 20)
        .map((one) => ({ at: one.started ?? one.created ?? now, result: one.result!, took: tookOf(one) })),
    };
  });

  const own = snapshot.jobs
    .filter(
      (one) => !one.owner && !one.hook && !one.name.startsWith('helm-install-') && !one.name.startsWith('labstead-'),
    )
    .filter(({ result, ended, created }) => !result || now - (ended ?? created ?? 0) < DAY)
    .map(
      (one): JobDraft => ({
        id: `${one.space}/job/${one.name}`,
        name: titleOf(one.name),
        state: one.result ?? 'running',
        enabled: !one.suspended,
        lastAt: one.started ?? one.created,
        took: tookOf(one),
        problem: one.result === 'succeeded' ? undefined : problemFor(one),
        runs: one.result ? [{ at: one.started ?? now, result: one.result, took: tookOf(one) }] : undefined,
        cannot: one.result ? ['run', 'enable', 'disable', 'stop'] : ['run', 'enable', 'disable'],
      }),
    );
  return [...scheduled, ...own];
}
