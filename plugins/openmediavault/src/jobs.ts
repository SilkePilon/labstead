import type { Draft, job } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { follow, list, maybe, rpc } from './rpc.ts';
import type { Cron, SmartJob } from './shapes.ts';

type JobItem = Draft<typeof job>;

const SYSTEM = 'system';
const TASK = 'task/';
const SMART = 'smart/';
const tests: Record<string, string> = { S: 'Short test', L: 'Long test', C: 'Transport test', O: 'Offline test' };
const leftOut = /backup|rsnapshot|borg|restic|duplicat/i;

const fixedRules: Record<string, string> = {
  hourly: '0 * * * *',
  daily: '0 0 * * *',
  weekly: '0 0 * * 0',
  monthly: '0 0 1 * *',
  yearly: '0 0 1 1 *',
};
const part = (value: string, every: boolean | undefined) => (every && value !== '*' ? `*/${value}` : value);

export const ruleOf = (one: Cron): string | undefined =>
  one.execution === 'exactly'
    ? [
        part(one.minute, one.everynminute),
        part(one.hour, one.everynhour),
        part(one.dayofmonth, one.everyndayofmonth),
        one.month,
        one.dayofweek,
      ].join(' ')
    : fixedRules[one.execution];

const cannotOf = (enabled: boolean): string[] => ['stop', enabled ? 'enable' : 'disable'];

const taskItem = (one: Cron, last: Last | undefined): JobItem => ({
  id: TASK + one.uuid,
  name: one.comment || one.command.slice(0, 60),
  machine: SYSTEM,
  state: last ? (last.problem ? 'failed' : 'succeeded') : 'scheduled',
  enabled: one.enable,
  schedule: ruleOf(one),
  lastAt: last?.at,
  took: last?.took,
  problem: last?.problem,
  cannot: cannotOf(one.enable),
});

const smartItem = (one: SmartJob, last: Last | undefined): JobItem => ({
  id: SMART + one.uuid,
  name: `${tests[one.type] ?? 'Test'} of ${one.devicefile?.replace(/^\/dev\//, '') || one.model || 'disk'}`,
  machine: SYSTEM,
  state: last ? (last.problem ? 'failed' : 'succeeded') : 'scheduled',
  enabled: one.enable,
  schedule: `0 ${one.hour} ${one.dayofmonth} ${one.month} ${one.dayofweek === '*' ? '*' : one.dayofweek}`,
  lastAt: last?.at,
  took: last?.took,
  problem: last?.problem,
  cannot: ['stop', 'enable', 'disable'],
});

interface Last {
  at: number;
  took: number;
  problem?: string;
}
type Lasts = Record<string, Last>;
const readLasts = async (lab: NasLab) => (await lab.keep.get<Lasts>('runs')) ?? {};

export async function collectJobs(lab: NasLab) {
  const [tasks, smart, lasts] = await Promise.all([
    list<Cron>(lab, 'Cron', 'getList', { type: ['userdefined'] }),
    maybe(list<SmartJob>(lab, 'Smart', 'getScheduleList')),
    readLasts(lab),
  ]);
  return {
    job: [
      ...tasks
        .filter(({ comment, command }) => !leftOut.test(`${comment} ${command}`))
        .map((one) => taskItem(one, lasts[TASK + one.uuid])),
      ...(smart ?? []).map((one) => smartItem(one, lasts[SMART + one.uuid])),
    ],
  };
}

const uuidOf = (id: string) => id.slice(id.indexOf('/') + 1);

export async function runJob(lab: NasLab, id: string) {
  const at = Date.now();
  const [service, method] = id.startsWith(SMART) ? ['Smart', 'executeScheduledTest'] : ['Cron', 'execute'];
  const file = await rpc<string>(lab, service!, method!, { uuid: uuidOf(id) });
  const failed = await follow(lab, file).then(
    () => undefined,
    (error: unknown) => error,
  );
  const problem = failed instanceof Error ? failed.message.slice(0, 200) : undefined;
  const last: Last = { at, took: Date.now() - at, ...(problem ? { problem } : {}) };
  await lab.keep.set('runs', { ...(await readLasts(lab)), [id]: last });
  lab.refresh('jobs');
  if (failed) throw failed;
}

export async function switchTask(lab: NasLab, id: string, enable: boolean) {
  const task = await rpc<object>(lab, 'Cron', 'get', { uuid: uuidOf(id) });
  await rpc(lab, 'Cron', 'set', { ...task, enable });
  const file = await rpc<string>(lab, 'Config', 'applyChangesBg', { modules: ['cron'], force: false });
  await follow(lab, file);
  lab.refresh('jobs');
}

export const LONGEST_RUN = '45m';
