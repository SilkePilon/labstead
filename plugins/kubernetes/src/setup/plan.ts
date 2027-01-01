import { type Change, HostError, type Setup, type YamlEdit } from '@labstead/sdk';
import { type AnyLab, read } from '../api/client.ts';
import type { Raw, Thing } from '../api/objects.ts';
import { writeBytes } from '../api/quantity.ts';
import { resources } from '../api/resources.ts';
import { type Doc, type Found, findManifest, join, noRepo, Repo } from '../gitops/repo.ts';
import { type GitPlace, isCommit, type Origin } from '../gitops/source.ts';
import { theCluster } from '../live/cluster.ts';
import { parseImage } from '../read/words.ts';
import { groupedNow, type Target } from '../target.ts';
import { type Context, contextFor } from './context.ts';
import { set, workloadEdits } from './fields.ts';
import { cleanManifest, containersOf, fileName } from './manifest.ts';
import { reachClasses } from './reach.ts';
import { knownSources, storedRelease } from './release.ts';
import { valueEdits } from './values.ts';

type Wanted = Partial<Setup>;
const names: Record<keyof Setup, string> = {
  image: 'image',
  chart: 'chart version',
  memory: 'memory limit',
  reserved: 'reserved memory',
  cpu: 'CPU limit',
  wait: 'health check',
  replicas: 'number of copies',
  restart: 'restart rule',
  reach: 'exposure',
  machines: 'choice of machines',
  storage: 'size of a volume',
  variables: 'variables',
};
const chartOwns = (keys: (keyof Setup)[], where: string) =>
  new HostError(
    'input',
    `The ${keys.map((key) => names[key]).join(' and ')} cannot be found in ${where}. Add it to the values of the chart by hand`,
  );

class Files {
  readonly #lab: AnyLab;
  readonly #texts = new Map<string, { change: Change; order: number }>();

  constructor(lab: AnyLab) {
    this.#lab = lab;
  }

  async edit(file: Omit<Change, 'after'>, edits: YamlEdit[]): Promise<void> {
    if (edits.length === 0) return;
    const key = `${file.repo ?? ''}/${file.path}`;
    const known = this.#texts.get(key)?.change ?? { ...file, after: file.before };
    known.after = await this.#lab.yaml.edit(known.after, edits);
    this.#texts.set(key, { change: known, order: this.#texts.size });
  }

  get changes(): Change[] {
    return [...this.#texts.values()].map(({ change }) => change).filter(({ before, after }) => before !== after);
  }
}

const inRepo = (repo: Repo, { path, text }: Pick<Doc, 'path' | 'text'>): Omit<Change, 'after'> => ({
  path,
  before: text,
  repo: repo.url,
  ...(repo.ref ? { branch: repo.ref } : {}),
});
const docAt = (thing: Thing, path: YamlEdit['path'] = []): YamlEdit['path'] => [
  { kind: thing.kind!, 'metadata.name': thing.metadata.name },
  ...path,
];
const moved = (edits: YamlEdit[], to: YamlEdit['path']): YamlEdit[] =>
  edits.map((edit) => ({ ...edit, path: [...to, ...edit.path] }));

function holds(value: Raw, path: YamlEdit['path']): boolean {
  let now = value;
  for (const step of path) {
    if (now === undefined || now === null) return false;
    now =
      typeof step === 'object'
        ? Array.isArray(now)
          ? now.find((one: Raw) => Object.entries(step).every(([key, wanted]) => one?.[key] === wanted))
          : undefined
        : now[step];
  }
  return now !== undefined;
}

const repoAt = (lab: AnyLab, { repo, branch }: GitPlace, name: string): Repo => {
  if (isCommit(branch)) throw new HostError('input', `${name} follows one fixed commit. Let it follow a branch first`);
  return new Repo(lab, repo, branch);
};

const reading = async <T>(url: string, work: Promise<T>): Promise<T> => {
  try {
    return await work;
  } catch (error) {
    if (error instanceof HostError && error.code === 'missing') throw noRepo(url);
    throw error;
  }
};

async function planManifest(files: Files, found: Found, context: Context, change: Wanted): Promise<void> {
  const { repo, doc, patches, layers } = found;
  const rest = { ...change };
  if (change.image) {
    const now = containersOf(doc.thing).find(({ name }) => name === context.container)?.image ?? '';
    const next = parseImage(change.image);
    const layer = layers.find(({ value }) =>
      (value.images ?? []).some(({ name }: { name: string }) => name === parseImage(now).name),
    );
    if (layer) {
      delete rest.image;
      const name = parseImage(now).name;
      const entry = layer.value.images.find((one: Raw) => one.name === name);
      const edits: YamlEdit[] = [];
      if (next.name !== (entry.newName ?? name)) edits.push(set(['images', { name }, 'newName'], next.name));
      if (next.digest) edits.push(set(['images', { name }, 'digest'], next.digest));
      else if (entry.digest) edits.push({ path: ['images', { name }, 'digest'], remove: true });
      if (next.tag) edits.push(set(['images', { name }, 'newTag'], next.tag));
      await files.edit(inRepo(repo, { path: layer.path, text: await repo.text(layer.path) }), edits);
    }
  }
  const merged = { ...doc.thing, spec: { ...doc.thing.spec, replicas: context.thing?.spec?.replicas } };
  for (const edit of workloadEdits(merged, context.container, rest, context.places, context.given)) {
    const home = patches.find(({ thing }) => holds(thing, edit.path)) ?? doc;
    await files.edit(inRepo(repo, home), moved([edit], docAt(home.thing)));
  }
}

async function planAround(lab: AnyLab, files: Files, place: GitPlace, context: Context, change: Wanted): Promise<void> {
  const repo = repoAt(lab, place, context.group.base);
  const hints = [context.group.base];
  for (const { id, name, size } of change.storage ?? []) {
    if (size === undefined || sizeNow(id) === size) continue;
    const found = await findManifest(repo, place.path, { kind: 'PersistentVolumeClaim', name }, [name, ...hints]);
    if (!found) throw new HostError('input', `The volume ${name} is not in ${place.path || 'the repository'}`);
    await files.edit(
      inRepo(repo, found.doc),
      moved([set(['spec', 'resources', 'requests', 'storage'], writeBytes(size))], docAt(found.doc.thing)),
    );
  }
  if (change.reach) {
    for (const ingress of await ingressesOf(lab, context)) {
      const found = await findManifest(repo, place.path, { kind: 'Ingress', name: ingress.metadata.name }, hints);
      if (!found)
        throw new HostError(
          'input',
          `The Ingress ${ingress.metadata.name} is not in ${place.path || 'the repository'}`,
        );
      await files.edit(
        inRepo(repo, found.doc),
        moved([set(['spec', 'ingressClassName'], classFor(change.reach))], docAt(found.doc.thing)),
      );
    }
  }
}

const sizeNow = (id: string): number | undefined => {
  const claim = theCluster().reflectors.claims.all.find(({ space, name }) => `${space}/${name}` === id);
  return claim?.size ?? claim?.asked;
};

const classFor = (reach: NonNullable<Setup['reach']>): string => {
  const found = reachClasses()[reach];
  if (!found)
    throw new HostError(
      'input',
      {
        public: 'Nothing in the cluster makes apps public',
        private: 'Nothing in the cluster makes apps private, such as the Tailscale operator',
        local: 'The cluster has no ingress for the home network',
      }[reach],
    );
  return found;
};

async function ingressesOf(lab: AnyLab, { group }: Context): Promise<Thing[]> {
  const grouped = await groupedNow(lab);
  const own = theCluster().reflectors.ingresses.all.filter(
    ({ space, rules }) =>
      space === group.space &&
      rules.some(({ service }) =>
        grouped.behind.get(`${space}/${service}`)?.some((unit) => group.units.some(({ key }) => key === unit.key)),
      ),
  );
  if (own.length === 0) throw new HostError('input', 'The app has no Ingress to change');
  return Promise.all(
    own.map(async ({ space, name }) => ({
      ...(await read(lab, resources.ingresses, space, name)),
      kind: 'Ingress',
      apiVersion: 'networking.k8s.io/v1',
    })),
  );
}

interface ValuesHome {
  file: Omit<Change, 'after'>;
  path: YamlEdit['path'];
  values: Raw;
  inner?: string;
}

async function definition(lab: AnyLab, origin: Origin): Promise<{ repo: Repo; doc: Doc }> {
  const { thing, definedBy, gitops } = origin;
  const kind = thing.kind ?? gitops.type;
  for (const place of definedBy?.git ?? []) {
    const repo = repoAt(lab, place, gitops.name);
    const found = await reading(place.repo, findManifest(repo, place.path, { kind, name: gitops.name }, [gitops.name]));
    if (found) return found;
  }
  throw new HostError('input', `The file that defines ${gitops.name} was not found in a repository`);
}

async function valuesHomes(lab: AnyLab, origin: Origin): Promise<ValuesHome[]> {
  const homes: ValuesHome[] = [];
  for (const { place, path } of origin.valueFiles) {
    const repo = repoAt(lab, place, origin.gitops.name);
    const text = await reading(place.repo, repo.text(path));
    homes.push({ file: inRepo(repo, { path, text }), path: [], values: (await lab.yaml.parse(text)) ?? {} });
  }
  if (origin.values === undefined && homes.length > 0) return homes;
  const { repo, doc } = await definition(lab, origin);
  const file = inRepo(repo, doc);
  if (origin.gitops.type === 'HelmRelease')
    return [...homes, { file, path: docAt(doc.thing, ['spec', 'values']), values: doc.thing.spec?.values ?? {} }];
  const base = helmPath(origin, doc.thing);
  const helm = base.reduce((value, key) => value?.[key as string], doc.thing as Raw) ?? {};
  if (typeof helm.values === 'string')
    return [
      ...homes,
      {
        file,
        path: docAt(doc.thing, [...base, 'values']),
        values: (await lab.yaml.parse(helm.values)) ?? {},
        inner: helm.values,
      },
    ];
  return [...homes, { file, path: docAt(doc.thing, [...base, 'valuesObject']), values: helm.valuesObject ?? {} }];
}

const helmPath = (origin: Origin, thing: Thing): (string | number)[] => {
  const sources = thing.spec?.sources as Raw[] | undefined;
  return sources ? ['spec', 'sources', Math.max(0, origin.chart?.index ?? 0), 'helm'] : ['spec', 'source', 'helm'];
};

async function putValues(
  lab: AnyLab,
  files: Files,
  homes: ValuesHome[],
  image: string,
  change: Wanted,
  where: string,
): Promise<void> {
  const lost: (keyof Setup)[] = [];
  for (const key of Object.keys(change) as (keyof Setup)[]) {
    const answers = homes
      .map((home) => ({ home, answer: valueEdits(home.values, undefined, image, { [key]: change[key] }) }))
      .filter(({ answer }) => answer.missing.length === 0);
    const filled = answers.filter(({ answer }) => answer.edits.length > 0);
    const best =
      filled.findLast(({ home, answer }) => answer.edits.some(({ path }) => holds(home.values, path.slice(0, -1)))) ??
      filled.at(-1);
    if (!best) {
      if (answers.length === 0) lost.push(key);
      continue;
    }
    const { home, answer } = best;
    if (home.inner === undefined) await files.edit(home.file, moved(answer.edits, home.path));
    else {
      home.inner = await lab.yaml.edit(home.inner, answer.edits);
      await files.edit(home.file, [set(home.path, home.inner)]);
    }
  }
  if (lost.length > 0) throw chartOwns(lost, where);
}

async function planChart(lab: AnyLab, files: Files, origin: Origin, context: Context, change: Wanted): Promise<void> {
  const { chart: version, ...settings } = change;
  if (version !== undefined) {
    const { repo, doc } = await definition(lab, origin);
    const path: YamlEdit['path'] =
      origin.gitops.type === 'HelmRelease'
        ? ['spec', 'chart', 'spec', 'version']
        : [...helmPath(origin, doc.thing).slice(0, -1), 'targetRevision'];
    await files.edit(inRepo(repo, doc), [set(docAt(doc.thing, path), version)]);
  }
  if (Object.keys(settings).length === 0) return;
  const homes = await valuesHomes(lab, origin);
  const image =
    containersOf(context.thing ?? ({} as Thing)).find(({ name }) => name === context.container)?.image ?? '';
  await putValues(lab, files, homes, image, settings, `the values of ${origin.chart?.chart ?? origin.gitops.name}`);
}

async function planLocalChart(
  lab: AnyLab,
  files: Files,
  place: GitPlace,
  origin: Origin,
  context: Context,
  change: Wanted,
): Promise<void> {
  const repo = repoAt(lab, place, origin.gitops.name);
  const { chart: version, ...settings } = change;
  const chartPath = join(place.path, 'Chart.yaml');
  const text = await repo.text(chartPath);
  const chart = await lab.yaml.parse<Raw>(text);
  const [dependency] = chart.dependencies ?? [];
  if (version !== undefined) {
    if (!dependency) throw new HostError('input', 'The chart is part of the repository and has no other version');
    await files.edit(inRepo(repo, { path: chartPath, text }), [
      set(['dependencies', { name: dependency.name }, 'version'], version),
    ]);
  }
  if (Object.keys(settings).length === 0) return;
  const paths =
    origin.valueFiles.length > 0 ? origin.valueFiles.map(({ path }) => path) : [join(place.path, 'values.yaml')];
  const homes = await Promise.all(
    paths.map(async (path) => {
      const body = await repo.text(path);
      return { file: inRepo(repo, { path, text: body }), path: [], values: (await lab.yaml.parse(body)) ?? {} };
    }),
  );
  const image =
    containersOf(context.thing ?? ({} as Thing)).find(({ name }) => name === context.container)?.image ?? '';
  await putValues(lab, files, homes, image, settings, `the values of ${chart.name}`);
}

async function planGit(lab: AnyLab, origin: Origin, context: Context, change: Wanted): Promise<Change[]> {
  const files = new Files(lab);
  if (origin.chart) {
    await planChart(lab, files, origin, context, change);
    return files.changes;
  }
  const { storage: _storage, reach: _reach, ...own } = change;
  for (const place of origin.git) {
    const repo = repoAt(lab, place, origin.gitops.name);
    const tree = await reading(place.repo, repo.tree(place.path));
    if (tree.some(({ path }) => path === join(place.path, 'Chart.yaml'))) {
      await planLocalChart(lab, files, place, origin, context, change);
      return files.changes;
    }
    const found = await findManifest(
      repo,
      place.path,
      { kind: context.unit.kind, name: context.unit.name, space: context.unit.space },
      [context.unit.name, context.group.base],
    );
    if (!found) continue;
    if (Object.keys(own).length > 0) await planManifest(files, found, context, own);
    await planAround(lab, files, place, context, change);
    return files.changes;
  }
  throw new HostError('input', `${context.unit.name} was not found in the repository of ${origin.gitops.name}`);
}

export const HELM_FILE = /^helm\/([^/]+)\/([^/]+)\.yaml$/;

async function planLive(lab: AnyLab, context: Context, change: Wanted): Promise<Change[]> {
  const files = new Files(lab);
  const { group, unit, thing, container, places, given } = context;
  const live = async (one: Thing, edits: YamlEdit[]) =>
    files.edit({ path: fileName(one), before: await lab.yaml.write(cleanManifest(one)) }, edits);
  if (group.release) {
    const stored = await storedRelease(lab, group.release);
    const source = stored && knownSources(lab).get(stored.chart);
    if (change.chart !== undefined && !source)
      throw new HostError(
        'input',
        'The chart repository is not known. Enter it in the settings of the Kubernetes plugin',
      );
    if (stored && source) {
      const { chart: version, ...settings } = change;
      const before = await lab.yaml.write({
        chart: stored.chart,
        repository: source,
        version: stored.version,
        values: stored.values,
      });
      const image = containersOf(thing ?? ({} as Thing)).find(({ name }) => name === container)?.image ?? '';
      const { edits, missing } = valueEdits(stored.values, stored.defaults, image, settings);
      if (missing.length > 0) throw chartOwns(missing, `the values of ${stored.chart}`);
      await files.edit({ path: `helm/${group.release.space}/${group.release.name}.yaml`, before }, [
        ...(version === undefined ? [] : [set(['version'], version)]),
        ...moved(edits, ['values']),
      ]);
      return files.changes;
    }
  }
  if (thing) await live(thing, workloadEdits(thing, container, change, places, given));
  for (const { id, size } of change.storage ?? []) {
    if (size === undefined || sizeNow(id) === size) continue;
    const [space = '', name = ''] = id.split('/');
    const claim = await read(lab, resources.claims, space, name);
    await live({ ...claim, kind: 'PersistentVolumeClaim', apiVersion: 'v1' }, [
      set(['spec', 'resources', 'requests', 'storage'], writeBytes(size)),
    ]);
  }
  if (change.reach)
    for (const ingress of await ingressesOf(lab, context))
      await live(ingress, [set(['spec', 'ingressClassName'], classFor(change.reach))]);
  if (change.chart !== undefined) throw new HostError('input', `${unit.name} was not installed from a chart`);
  return files.changes;
}

export async function planSetup(
  lab: AnyLab,
  { item, change }: { item: Target; change: Wanted },
): Promise<{ files: Change[] }> {
  const context = await contextFor(lab, item);
  const { restart: _restart, ...wanted } = change;
  return {
    files: context.origin ? await planGit(lab, context.origin, context, wanted) : await planLive(lab, context, wanted),
  };
}
