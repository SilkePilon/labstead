import { type AnyLab, listAll, statusOf } from '../../kubernetes/src/api/client.ts';
import { type Resource, resources } from '../../kubernetes/src/api/resources.ts';
import { Reflector } from '../../kubernetes/src/live/reflector.ts';
import { type FluxSource, Overview, readSource, type Synced, slimKustomization, slimRelease } from './items.ts';

const reflectors = [
  new Reflector<Synced>({ resource: resources.kustomizations, slim: slimKustomization }),
  new Reflector<Synced>({ resource: resources.helmReleases, slim: slimRelease }),
];
const buckets: Resource = { ...resources.gitRepositories, plural: 'buckets', kind: 'Bucket' };
const kinds: Resource[] = [resources.gitRepositories, resources.ociRepositories, resources.helmRepositories, buckets];
let sources: FluxSource[] = [];
let watching = false;

export const items = (): Synced[] => reflectors.flatMap(({ all }) => all);
export const overview = (): Overview => new Overview(items(), sources);

async function readSources(lab: AnyLab): Promise<void> {
  const lists = await Promise.all(
    kinds.map((resource) =>
      listAll(lab, resource).then(
        (things) => things.map(readSource(resource.kind)),
        (error) => {
          if (statusOf(error) === 404 || statusOf(error) === 403) return [];
          throw error;
        },
      ),
    ),
  );
  sources = lists.flat();
}

async function list(lab: AnyLab): Promise<void> {
  const states = await Promise.all(reflectors.map((reflector) => reflector.list(lab, [undefined])));
  if (states.every((state) => state === 'absent')) throw new Error('Flux is not installed in this cluster');
  if (!states.includes('open')) throw new Error(reflectors[0]!.problem ?? 'The Flux objects cannot be read');
}

export async function ready(lab: AnyLab): Promise<Overview> {
  for (let turn = 0; watching && reflectors[0]!.listedAt === 0 && turn < 100; turn++) await lab.sleep(100);
  await Promise.all([watching ? undefined : list(lab), readSources(lab)]);
  return overview();
}

export async function follow(lab: AnyLab, changed: () => void): Promise<void> {
  watching = true;
  try {
    await list(lab);
    await Promise.race(
      reflectors
        .filter(({ access }) => access !== 'absent')
        .map((reflector) => reflector.follow(lab, undefined, changed)),
    );
  } finally {
    watching = false;
  }
}
