import { HostError, type Source } from '@labstead/sdk';
import { type AnyLab, change, listAll, read, statusOf } from '../../kubernetes/src/api/client.ts';
import { conditionOf, type Raw } from '../../kubernetes/src/api/objects.ts';
import { pathOf, type Resource, resources } from '../../kubernetes/src/api/resources.ts';
import { type Kind, slimKustomization, slimRelease } from './items.ts';

export interface Target {
  id: string;
  name: string;
  from?: Source[];
}
const REQUEST = 'reconcile.fluxcd.io/requestedAt';
const known: Record<string, Resource> = {
  Kustomization: resources.kustomizations,
  HelmRelease: resources.helmReleases,
  GitRepository: resources.gitRepositories,
  OCIRepository: resources.ociRepositories,
  HelmRepository: resources.helmRepositories,
  Bucket: { ...resources.gitRepositories, plural: 'buckets', kind: 'Bucket' },
};
interface Place {
  kind: string;
  space: string;
  name: string;
}
const placeOf = (lab: AnyLab, item: Target): Place & { kind: Kind } => {
  const id = item.from?.find(({ connection }) => connection === lab.connection.id)?.id ?? item.id;
  const [kind, space = '', name = ''] = id.split('/');
  return { kind: kind as Kind, space, name };
};

async function request(lab: AnyLab, { kind, space, name }: Place, limit: number): Promise<void> {
  const resource = known[kind]!;
  const at = new Date().toISOString();
  await change(lab, pathOf(resource, space, name), { metadata: { annotations: { [REQUEST]: at } } }, 'merge');
  const startedAt = Date.now();
  let said = '';
  let told = '';
  while (Date.now() - startedAt < limit) {
    await lab.sleep(1000);
    const now = await read(lab, resource, space, name);
    const ready = conditionOf(now, 'Ready');
    const handled = now.status?.lastHandledReconcileAt === at;
    if (ready?.message && ready.message !== told && (handled || ready.status === 'Unknown'))
      lab.print(`${kind} ${name}: ${(told = ready.message)}`, ready.status === 'False' ? 'error' : undefined);
    if (handled && ready && ready.status !== 'Unknown' && conditionOf(now, 'Reconciling')?.status !== 'True') {
      if (ready.status === 'True') return;
      throw new HostError('service', `${name}: ${ready.message ?? ready.reason}`);
    }
    if (ready?.status === 'False' && ready.reason === 'DependencyNotReady')
      throw new HostError('input', `${name}: ${ready.message}`);
    const text = ready?.status === 'Unknown' && ready.message ? ready.message.slice(0, 120) : '';
    if (text && text !== said) lab.step((said = text));
  }
  throw new HostError('timeout', `Flux did not finish ${name} in time. Check if its controllers run`);
}

async function sourceFor(lab: AnyLab, place: Place & { kind: Kind }): Promise<Place | undefined> {
  const thing = await read(lab, known[place.kind]!, place.space, place.name);
  if (thing.spec?.suspend) throw new HostError('input', `${place.name} is paused. Resume it first`);
  return (place.kind === 'Kustomization' ? slimKustomization(thing) : slimRelease(thing)).source;
}

export async function refresh(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const source = await sourceFor(lab, placeOf(lab, item));
  if (source) await request(lab, source, 120_000);
}

export async function sync(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const place = placeOf(lab, item);
  const source = await sourceFor(lab, place);
  if (source) {
    lab.step('Checking for changes…');
    await request(lab, source, 120_000);
  }
  lab.step('Syncing…');
  await request(lab, place, 900_000);
}

const suspend =
  (on: boolean) =>
  async (lab: AnyLab, { item }: { item: Target }): Promise<string | undefined> => {
    const { kind, space, name } = placeOf(lab, item);
    const thing = await change(lab, pathOf(known[kind]!, space, name), { spec: { suspend: on || null } }, 'merge');
    const parent = thing.metadata.labels?.['kustomize.toolkit.fluxcd.io/name'];
    return parent && parent !== name
      ? `${parent} manages this and sets it back at its next sync, unless git says the same`
      : undefined;
  };
export const pause = suspend(true);
export const resume = suspend(false);

export async function updater(lab: AnyLab): Promise<{ active: boolean; facts: { icon: string; text: string }[] }> {
  const versions = ['v1', 'v1beta2', 'v1beta1'];
  for (const version of versions) {
    const resource: Resource = {
      group: 'image.toolkit.fluxcd.io',
      version,
      plural: 'imageupdateautomations',
      kind: 'ImageUpdateAutomation',
      spaced: true,
    };
    try {
      const list = (await listAll(lab, resource)).filter(({ spec }: Raw) => !spec?.suspend);
      return {
        active: list.length > 0,
        facts: list.map(({ metadata, spec }) => ({
          icon: 'sync',
          text: `${metadata.name}, every ${spec?.interval ?? 'hour'}`,
        })),
      };
    } catch (error) {
      if (statusOf(error) !== 404) throw error;
    }
  }
  return { active: false, facts: [] };
}
