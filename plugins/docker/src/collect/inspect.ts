import { isMissing } from '../engine/errors.ts';
import { each } from '../engine/pool.ts';
import type { AnyLab, Inspect, Summary } from '../engine/types.ts';

interface Kept {
  mark: string;
  at: number;
  details: Inspect;
}

const OLD = 300_000;
const kept = new Map<string, Kept>();
let changes = 0;

export const inspectedAt = () => changes;

export const markOf = ({ State, Status, Names }: Summary) =>
  [
    State,
    State === 'running' ? Status.replace(/^Up .*?(\(|$)/, '$1') : State === 'exited' ? '' : Status,
    ...(Names ?? []),
  ].join('|');

const uptimes: Record<string, number> = {
  second: 1,
  minute: 60,
  hour: 3600,
  day: 86_400,
  week: 604_800,
  month: 2_592_000,
  year: 31_536_000,
};

function startedLater({ State, Status }: Summary, { details }: Kept): boolean {
  if (State !== 'running') return false;
  const [, amount, unit] = /^Up (?:About )?(\d+|an?) (\w+?)s?( |$)/.exec(Status) ?? [];
  if (!unit || !(unit in uptimes))
    return /Less than/.test(Status) && Date.now() - Date.parse(details.State.StartedAt) > 5000;
  const most = ((Number(amount) || 1) + 1) * uptimes[unit]! * 1000;
  return Date.now() - Date.parse(details.State.StartedAt) > most + 60_000;
}

export const forget = (id: string) => void kept.delete(id);

const slim = ({
  Id,
  Created,
  Name,
  Image,
  RestartCount,
  State,
  Config,
  HostConfig,
  Mounts,
  NetworkSettings,
}: Inspect): Inspect => ({
  Id,
  Created,
  Name,
  Image,
  RestartCount,
  State: State.Health ? { ...State, Health: { ...State.Health, Log: State.Health.Log?.slice(-1) } } : State,
  Config: { ...Config, Labels: null },
  HostConfig,
  Mounts,
  NetworkSettings: { Networks: NetworkSettings.Networks, Ports: NetworkSettings.Ports },
});

export async function inspectAll(lab: AnyLab, list: Summary[]): Promise<Map<string, Inspect>> {
  const present = new Set(list.map(({ Id }) => Id));
  const found = new Map<string, Inspect>();
  for (const id of kept.keys()) if (!present.has(id)) kept.delete(id);
  const old = list.filter((seen) => {
    const known = kept.get(seen.Id);
    if (known) found.set(seen.Id, known.details);
    return !known || known.mark !== markOf(seen) || Date.now() - known.at > OLD || startedLater(seen, known);
  });
  if (old.length > 0) changes++;
  await each(old, async (seen) => {
    try {
      const details = slim(await lab.get<Inspect>(`/containers/${seen.Id}/json`));
      kept.set(seen.Id, { mark: markOf(seen), at: Date.now() - Math.random() * 60_000, details });
      found.set(seen.Id, details);
    } catch (error) {
      if (!isMissing(error)) throw error;
      kept.delete(seen.Id);
      found.delete(seen.Id);
    }
  });
  return found;
}
