import type { Draft, job } from '@labstead/sdk';
import { type Held, ownId } from '../act/find.ts';
import { human } from '../apps/names.ts';
import { nameOf, type Unit } from '../apps/unit.ts';
import { toText } from '../engine/bytes.ts';
import { readFrames } from '../engine/frames.ts';
import type { AnyLab } from '../engine/types.ts';
import { machineId } from './ids.ts';
import { look } from './look.ts';

type Job = Draft<typeof job>;
interface Ran {
  at: number;
  took: number;
  problem?: string;
}
export interface Planned {
  id: string;
  name: string;
  schedule: string;
  unit: Unit;
  command?: string;
}

const label = /^ofelia\.(job-exec|job-run)\.([^.]+)\.(schedule|command|container)$/;
const units: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const named: Record<string, number> = {
  '@hourly': units.h!,
  '@daily': units.d!,
  '@midnight': units.d!,
  '@weekly': 7 * units.d!,
};

export const everyOf = (schedule: string): number | undefined => {
  const parts = [...(/^@every\s+(.+)$/.exec(schedule)?.[1] ?? '').matchAll(/(\d+)([smhd])/g)];
  return (
    named[schedule] ??
    (parts.length > 0 ? parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * units[unit!]!, 0) : undefined)
  );
};

export function findJobs(all: Unit[]): Planned[] {
  return all.flatMap((unit) => {
    const jobs = new Map<string, Record<string, string>>();
    for (const [name, value] of Object.entries(unit.labels)) {
      const [, type, id, key] = label.exec(name) ?? [];
      if (type && id && key) jobs.set(`${type}.${id}`, { ...jobs.get(`${type}.${id}`), [key]: value });
    }
    return [...jobs].flatMap(([key, { schedule, command, container }]): Planned[] => {
      const target = container ? all.find((one) => one.name === container) : unit;
      const isExec = key.startsWith('job-exec');
      if (!schedule || !target || (!isExec && !container) || (isExec && !command)) return [];
      return [
        {
          id: `${nameOf(unit.seen)}/${key}`,
          name: human(key.split('.')[1]!),
          schedule,
          unit: target,
          ...(isExec ? { command: command! } : {}),
        },
      ];
    });
  });
}

const keyOf = (id: string) => `job:${id}`;

export async function collectJobs(lab: AnyLab): Promise<{ job: Job[] }> {
  const view = await look(lab);
  const list = findJobs(view.units).map(async ({ id, name, schedule, unit }): Promise<Job> => {
    const ran = await lab.keep.get<Ran>(keyOf(id));
    const every = everyOf(schedule);
    const app = view.groups.find((group) => group.units.includes(unit))?.id;
    return {
      id,
      name,
      state: ran ? (ran.problem ? 'failed' : 'succeeded') : 'scheduled',
      enabled: true,
      machine: machineId,
      ...(app ? { app } : {}),
      ...(every ? { every } : { schedule }),
      ...(ran ? { lastAt: ran.at, took: ran.took, ...(ran.problem ? { problem: ran.problem } : {}) } : {}),
      cannot: ['stop', 'enable', 'disable'],
    };
  });
  return { job: await Promise.all(list) };
}

async function execute(lab: AnyLab, { unit, command }: Planned): Promise<string | undefined> {
  if (command === undefined) {
    await lab.post(`/containers/${unit.seen.Id}/start`, undefined, { ok: [304] });
    const { StatusCode } = await lab.post<{ StatusCode: number }>(`/containers/${unit.seen.Id}/wait`, undefined, {
      timeout: '55m',
    });
    return StatusCode === 0 ? undefined : `Exit code ${StatusCode}`;
  }
  const { Id } = await lab.post<{ Id: string }>(`/containers/${unit.seen.Id}/exec`, {
    AttachStdout: true,
    AttachStderr: true,
    Cmd: ['sh', '-c', command],
  });
  const pipe = await lab.upgrade(`/exec/${Id}/start`, { method: 'POST', json: { Detach: false, Tty: false } });
  let last = '';
  for await (const { data } of readFrames(pipe)) last = `${last}${toText(data)}`.slice(-300);
  const { ExitCode } = await lab.get<{ ExitCode: number }>(`/exec/${Id}/json`);
  return ExitCode === 0 ? undefined : last.trim().split('\n').at(-1) || `Exit code ${ExitCode}`;
}

export async function runJob(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const planned = findJobs((await look(lab)).units).find(({ id }) => id === ownId(lab, item));
  if (!planned) throw new Error(`${item.name} does not exist anymore`);
  const at = Date.now();
  const problem = await execute(lab, planned);
  await lab.keep.set(keyOf(planned.id), { at, took: Date.now() - at, ...(problem ? { problem } : {}) });
  lab.refresh('jobs');
  if (problem) throw new Error(`${planned.name} failed: ${problem}`);
}
