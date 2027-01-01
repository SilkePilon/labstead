import type { Item, LogLine, LogQuery } from '@labstead/sdk';
import { type Any, MINUTE } from '../../_media/api.ts';
import { startOrder } from '../../docker/src/act/order.ts';
import type { Unit } from '../../docker/src/apps/unit.ts';
import { logsOf } from '../../docker/src/talk/logs.ts';
import { isOwn } from './collect.ts';
import { inEnvironment, type Named, readStacks, readUnits, type Stack } from './environments.ts';

type Held = Pick<Item, 'id' | 'kind'>;
interface Target {
  environment: number;
  units: Unit[];
  group: Named;
}
const DEPLOYING = 3;
const BROKEN = 4;
const LONGEST = 25 * MINUTE;

async function targetOf(lab: Any, { id, kind }: Held): Promise<Target> {
  const split = id.indexOf('/');
  const environment = Number(id.slice(0, split));
  const own = id.slice(split + 1);
  const { groups } = await readUnits(lab, environment);
  for (const group of groups) {
    if (kind === 'app' && group.id === own) return { environment, group, units: group.units };
    const unit = kind === 'part' ? group.units.find((one) => one.id === own) : undefined;
    if (unit) return { environment, group, units: [unit] };
  }
  throw new Error('This container no longer exists');
}

const isOn = ({ seen }: Unit) => seen.State === 'running' || seen.State === 'restarting';

export async function power(lab: Any, item: Held, way: 'start' | 'stop' | 'restart') {
  const { environment, units } = await targetOf(lab, item);
  const docker = inEnvironment(lab, environment);
  if (way === 'stop' && units.some(isOwn)) throw new Error('Nothing could start this again. Stop it on its machine');
  const ordered = startOrder(units);
  const resting = ordered.filter((unit) => !isOn(unit));
  const chosen = way === 'start' ? resting : way === 'stop' ? ordered.reverse().filter(isOn) : ordered;
  for (const [index, { name, seen }] of chosen.entries()) {
    lab.step(name, (100 * index) / chosen.length);
    const action = way === 'start' && seen.State === 'paused' ? 'unpause' : way;
    await docker.post(`/containers/${seen.Id}/${action}`, undefined, { ok: [304], timeout: '90s' });
  }
  lab.refresh('hosts');
}

async function deploy(lab: Any, { Id, EndpointId, Env, GitConfig }: Stack) {
  const query = { endpointId: EndpointId };
  const common = { env: Env ?? [], prune: false, pullImage: true };
  if (GitConfig) {
    await lab.put(
      `/api/stacks/${Id}/git/redeploy`,
      {
        ...common,
        repositoryReferenceName: GitConfig.ReferenceName ?? '',
        repositoryAuthentication: Boolean(GitConfig.Authentication),
      },
      { query, timeout: '20m' },
    );
    return;
  }
  const { StackFileContent } = await lab.get<{ StackFileContent: string }>(`/api/stacks/${Id}/file`);
  await lab.put(`/api/stacks/${Id}`, { ...common, stackFileContent: StackFileContent }, { query, timeout: '20m' });
}

interface Progress extends Stack {
  DeploymentStatus?: { Status: number; Message?: string }[] | null;
}

export async function updateStack(lab: Any, item: Held) {
  const { environment, group } = await targetOf(lab, item);
  const stack = (await readStacks(lab)).find(
    ({ EndpointId, Name }) => EndpointId === environment && Name === group.space,
  );
  if (!stack) throw new Error('This app is not part of a stack in Portainer');
  lab.step(`Updating ${stack.Name}…`);
  await deploy(lab, stack);
  const end = Date.now() + LONGEST;
  while (Date.now() < end) {
    const { Status, DeploymentStatus } = await lab.get<Progress>(`/api/stacks/${stack.Id}`);
    if (Status === BROKEN)
      throw new Error(DeploymentStatus?.at(-1)?.Message?.slice(0, 300) || 'Portainer could not start the stack');
    if (Status !== DEPLOYING) {
      lab.refresh('hosts');
      return;
    }
    await lab.sleep('2s');
  }
  throw new Error('The stack was not ready after 25 minutes');
}

export async function* readLogs(lab: Any, { item, query }: { item: Item; query: LogQuery }): AsyncGenerator<LogLine> {
  const { environment, units } = await targetOf(lab, item);
  yield* logsOf(inEnvironment(lab, environment), units, query);
}
