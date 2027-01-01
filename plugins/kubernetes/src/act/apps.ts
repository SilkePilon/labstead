import { HostError } from '@labstead/sdk';
import { type AnyLab, change, clear, find, read } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { type Group, gitopsOf } from '../read/groups.ts';
import type { Unit } from '../read/units.ts';
import { isHelper } from '../read/words.ts';
import { groupFor, podFor, type Target } from '../target.ts';
import { waitReady, waitStopped, workloads } from './rollout.ts';

export const REPLICAS = 'labstead/replicas';
export const STOPPED = 'labstead/stopped';
const RESTARTED = 'kubectl.kubernetes.io/restartedAt';
const SKIP = 'argocd.argoproj.io/skip-reconcile';
const FLUX_OFF = 'kustomize.toolkit.fluxcd.io/reconcile';

const isDependency = (unit: Unit) => isHelper(unit.images[0]?.image ?? '', unit.name);
const startOrder = (group: Group) => [...group.units].sort((a, b) => Number(isDependency(b)) - Number(isDependency(a)));
const virtualMachine = (unit: Unit, verb: 'start' | 'stop' | 'restart') =>
  `/apis/subresources.kubevirt.io/v1/namespaces/${unit.space}/virtualmachines/${unit.name}/${verb}`;
const pathFor = (unit: Unit) => pathOf(workloads[unit.kind]!, unit.space, unit.name);

async function restartUnit(lab: AnyLab, unit: Unit): Promise<void> {
  const now = new Date().toISOString();
  if (workloads[unit.kind])
    await change(lab, pathFor(unit), { spec: { template: { metadata: { annotations: { [RESTARTED]: now } } } } });
  else if (unit.kind === 'Cluster')
    await change(
      lab,
      pathOf(resources.postgres, unit.space, unit.name),
      { metadata: { annotations: { [RESTARTED]: now } } },
      'merge',
    );
  else if (unit.kind === 'VirtualMachine') await clear(lab.put(virtualMachine(unit, 'restart'), {}));
  else if (unit.kind === 'Other')
    for (const pod of unit.pods) await clear(lab.delete(pathOf(resources.pods, pod.space, pod.name)));
  else throw new HostError('input', `${unit.name} is a single pod that nothing starts again`);
}

export async function restartApp(lab: AnyLab, item: Target): Promise<void> {
  const { group } = await groupFor(lab, item);
  const own = group.units.filter((unit) => !unit.stopped && !isDependency(unit));
  const units = own.length > 0 ? own : group.units.filter((unit) => !unit.stopped);
  if (units.length === 0) throw new HostError('input', `${item.name} is stopped`);
  const since = Date.now();
  for (const unit of units) await restartUnit(lab, unit);
  for (const unit of units) await waitReady(lab, unit, { since });
}

async function pauseSync(lab: AnyLab, group: Group, pause: boolean): Promise<void> {
  const { gitops } = group;
  if (gitops?.by !== 'argocd') return;
  const spaces = gitops.space ? [gitops.space] : ['argocd', 'argo-cd'];
  for (const space of spaces) {
    const app = await find(lab, resources.argoApps, space, gitops.name);
    if (!app) continue;
    if (!app.spec?.syncPolicy?.automated?.selfHeal && pause) return;
    await change(
      lab,
      pathOf(resources.argoApps, space, gitops.name),
      { metadata: { annotations: { [SKIP]: pause ? 'true' : null } } },
      'merge',
    );
    if (pause) lab.note(`Argo CD leaves ${gitops.name} alone until the app is started again`);
    return;
  }
}

const fluxMark = (unit: Unit, off: boolean) =>
  gitopsOf(unit)?.type === 'Kustomization' ? { [FLUX_OFF]: off ? 'disabled' : null } : {};

async function stopUnit(lab: AnyLab, unit: Unit): Promise<void> {
  if (unit.kind === 'DaemonSet') {
    await change(lab, pathFor(unit), {
      metadata: { annotations: fluxMark(unit, true) },
      spec: { template: { spec: { nodeSelector: { [STOPPED]: 'true' } } } },
    });
  } else if (workloads[unit.kind]) {
    const { spec } = await read(lab, workloads[unit.kind]!, unit.space, unit.name);
    const replicas = spec?.replicas ?? 1;
    if (replicas > 0)
      await change(lab, pathFor(unit), {
        metadata: { annotations: { [REPLICAS]: String(replicas), ...fluxMark(unit, true) } },
        spec: { replicas: 0 },
      });
  } else if (unit.kind === 'Cluster') {
    await change(
      lab,
      pathOf(resources.postgres, unit.space, unit.name),
      { metadata: { annotations: { 'cnpg.io/hibernation': 'on' } } },
      'merge',
    );
  } else if (unit.kind === 'VirtualMachine') await clear(lab.put(virtualMachine(unit, 'stop'), {}));
  else throw new HostError('input', `${unit.name} is a single pod that cannot be stopped, only removed`);
}

async function startUnit(lab: AnyLab, unit: Unit): Promise<void> {
  if (unit.kind === 'DaemonSet') {
    await change(lab, pathFor(unit), {
      metadata: { annotations: fluxMark(unit, false) },
      spec: { template: { spec: { nodeSelector: { [STOPPED]: null } } } },
    });
  } else if (workloads[unit.kind]) {
    const { spec, metadata }: Thing = await read(lab, workloads[unit.kind]!, unit.space, unit.name);
    if ((spec?.replicas ?? 1) > 0) return;
    const replicas = Math.max(1, Number(metadata.annotations?.[REPLICAS]) || 1);
    await change(lab, pathFor(unit), {
      metadata: { annotations: { [REPLICAS]: null, ...fluxMark(unit, false) } },
      spec: { replicas },
    });
  } else if (unit.kind === 'Cluster') {
    await change(
      lab,
      pathOf(resources.postgres, unit.space, unit.name),
      { metadata: { annotations: { 'cnpg.io/hibernation': 'off' } } },
      'merge',
    );
  } else if (unit.kind === 'VirtualMachine') await clear(lab.put(virtualMachine(unit, 'start'), {}));
}

export async function stopApp(lab: AnyLab, item: Target): Promise<void> {
  const { group } = await groupFor(lab, item);
  const units = startOrder(group)
    .reverse()
    .filter((unit) => !unit.stopped);
  await pauseSync(lab, group, true);
  for (const unit of units) {
    lab.step(`${unit.name} is stopping…`);
    await stopUnit(lab, unit);
    await waitStopped(lab, unit);
  }
}

export async function startApp(lab: AnyLab, item: Target): Promise<void> {
  const { group } = await groupFor(lab, item);
  const since = Date.now();
  for (const unit of startOrder(group).filter(({ stopped }) => stopped)) {
    lab.step(`${unit.name} is starting…`);
    await startUnit(lab, unit);
    await waitReady(lab, unit, { since });
  }
  await pauseSync(lab, group, false);
}

export async function removePod(lab: AnyLab, item: Target): Promise<void> {
  const { pod } = await podFor(lab, item);
  const path = pathOf(resources.pods, pod.space, pod.name);
  await clear(lab.delete(path));
  for (let turn = 0; turn < 120; turn++) {
    const left = await find(lab, resources.pods, pod.space, pod.name);
    if (!left || left.metadata.uid !== pod.id) return;
    await lab.sleep(1000);
  }
  throw new HostError('timeout', `${pod.name} does not stop`);
}

export async function restartPod(lab: AnyLab, item: Target): Promise<void> {
  const { unit } = await podFor(lab, item);
  if (unit.kind === 'Pod') throw new HostError('input', `${unit.name} is a single pod that nothing starts again`);
  const since = Date.now();
  await removePod(lab, item);
  await waitReady(lab, unit, { since });
}
