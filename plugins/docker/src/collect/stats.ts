import { each } from '../engine/pool.ts';
import type { AnyLab, CpuStats, Stats, Summary } from '../engine/types.ts';

export interface Usage {
  cpu?: number;
  memory?: number;
}
interface Sample {
  at: number;
  used: number;
  system: number;
}

const samples = new Map<string, Sample>();

export function readMemory({ memory_stats }: Stats): number | undefined {
  const { usage, stats = {} } = memory_stats ?? {};
  if (!usage) return undefined;
  const cache = stats.total_inactive_file ?? stats.inactive_file ?? 0;
  return cache < usage ? usage - cache : usage;
}

const sampleOf = (at: string, { cpu_usage, system_cpu_usage }: CpuStats): Sample | undefined => {
  const time = Date.parse(at);
  return cpu_usage?.total_usage === undefined || !(time > 0)
    ? undefined
    : { at: time, used: cpu_usage.total_usage, system: system_cpu_usage ?? 0 };
};

export function readCpu(before: Sample, after: Sample): number | undefined {
  const used = after.used - before.used;
  const time = (after.at - before.at) * 1e6;
  return time > 2e8 && used >= 0 ? used / time : undefined;
}

function read(id: string, stats: Stats): Usage {
  const after = sampleOf(stats.read, stats.cpu_stats ?? {});
  const before = samples.get(id) ?? sampleOf(stats.preread ?? '', stats.precpu_stats ?? {});
  if (after) samples.set(id, after);
  const cpu = before && after ? readCpu(before, after) : undefined;
  const memory = readMemory(stats);
  return { ...(cpu === undefined ? {} : { cpu }), ...(memory === undefined ? {} : { memory }) };
}

async function measure(lab: AnyLab, ids: string[]): Promise<Map<string, Usage>> {
  const found = await each(
    ids,
    async (id): Promise<[string, Usage]> => {
      try {
        return [
          id,
          read(
            id,
            await lab.get<Stats>(`/containers/${id}/stats`, {
              query: { stream: false, 'one-shot': true },
              timeout: '12s',
            }),
          ),
        ];
      } catch {
        return [id, {}];
      }
    },
    16,
  );
  return new Map(found);
}

export async function readUsage(lab: AnyLab, list: Summary[]): Promise<Map<string, Usage>> {
  const ids = list.filter(({ State }) => State === 'running').map(({ Id }) => Id);
  const running = new Set(ids);
  for (const id of samples.keys()) if (!running.has(id)) samples.delete(id);
  const isNew = ids.length > 0 && !ids.some((id) => samples.has(id));
  const usage = await measure(lab, ids);
  if (!isNew || [...usage.values()].some(({ cpu }) => cpu !== undefined)) return usage;
  await lab.sleep(1000);
  return measure(lab, ids);
}
