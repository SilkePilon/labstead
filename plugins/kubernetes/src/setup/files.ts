import type { SetupFile } from '@labstead/sdk';
import { workloads } from '../act/rollout.ts';
import { type AnyLab, find } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { type ResourceId, resources } from '../api/resources.ts';
import { join, Repo } from '../gitops/repo.ts';
import type { Origin } from '../gitops/source.ts';
import { theCluster } from '../live/cluster.ts';
import { groupedNow, type Target } from '../target.ts';
import { type Context, contextFor } from './context.ts';
import { cleanManifest, fileName } from './manifest.ts';

const MOST = 40;
const isText = (path: string) =>
  /\.(ya?ml|json|toml|env|conf|ini|txt|sh)$/.test(path) || /(^|\/)Kustomization$/.test(path);

async function gitFiles(lab: AnyLab, origin: Origin, names: Set<string>): Promise<SetupFile[]> {
  const found = new Map<string, SetupFile>();
  const add = (repo: Repo, path: string, text: string) =>
    found.set(`${repo.url}/${path}`, {
      path,
      text,
      repo: repo.url,
      ...(repo.ref ? { branch: repo.ref } : {}),
      writes: true,
    });
  for (const place of origin.git) {
    const repo = new Repo(lab, place.repo, place.branch);
    const files = (await repo.tree(place.path)).filter(({ path, size }) => isText(path) && size < 200_000);
    if (files.length <= MOST) for (const { path } of files) add(repo, path, await repo.text(path));
    else {
      for (const name of names) {
        const doc = await repo.find(place.path, [name], ({ thing }) => thing.metadata?.name === name);
        if (doc) add(repo, doc.path, doc.text);
      }
    }
  }
  for (const { place, path } of origin.valueFiles) {
    const repo = new Repo(lab, place.repo, place.branch);
    add(repo, join('', path), await repo.text(path));
  }
  const kind = origin.thing.kind ?? origin.gitops.type;
  for (const place of origin.definedBy?.git ?? []) {
    const repo = new Repo(lab, place.repo, place.branch);
    const doc = await repo.find(
      place.path,
      [origin.gitops.name],
      ({ thing }) => thing.kind === kind && thing.metadata?.name === origin.gitops.name,
    );
    if (doc) add(repo, doc.path, doc.text);
  }
  return [...found.values()];
}

async function liveFiles(lab: AnyLab, { group }: Context): Promise<SetupFile[]> {
  const { snapshot } = theCluster();
  const grouped = await groupedNow(lab);
  const keys = new Set(group.units.map(({ key }) => key));
  const mine = (service: string | undefined) =>
    grouped.behind.get(`${group.space}/${service}`)?.some(({ key }) => keys.has(key)) ?? false;
  const claims = new Set(group.units.flatMap((unit) => unit.claims));
  const wanted: [ResourceId, string][] = [
    ...snapshot.services
      .filter(({ space, name }) => space === group.space && mine(name))
      .map(({ name }): [ResourceId, string] => ['services', name]),
    ...snapshot.ingresses
      .filter(({ space, rules }) => space === group.space && rules.some(({ service }) => mine(service)))
      .map(({ name }): [ResourceId, string] => ['ingresses', name]),
    ...snapshot.ingressRoutes
      .filter(({ space, rules }) => space === group.space && rules.some(({ service }) => mine(service)))
      .map(({ name }): [ResourceId, string] => ['ingressRoutes', name]),
    ...[...claims].map((name): [ResourceId, string] => ['claims', name]),
    ...group.crons.map(({ name }): [ResourceId, string] => ['cronJobs', name]),
  ];
  const things: Thing[] = [];
  for (const unit of group.units) {
    const resource = workloads[unit.kind];
    if (!resource) continue;
    const thing = await find(lab, resource, unit.space, unit.name);
    if (thing) things.push({ ...thing, apiVersion: 'apps/v1', kind: unit.kind });
  }
  for (const [id, name] of wanted) {
    const resource = resources[id];
    const thing = await find(lab, resource, group.space, name);
    if (thing)
      things.push({
        ...thing,
        apiVersion: resource.group ? `${resource.group}/${resource.version}` : resource.version,
        kind: resource.kind,
      });
  }
  return Promise.all(
    things.map(async (thing) => ({
      path: fileName(thing),
      text: await lab.yaml.write(cleanManifest(thing)),
      writes: true,
    })),
  );
}

export async function readFiles(lab: AnyLab, { item }: { item: Target }): Promise<SetupFile[]> {
  const context = await contextFor(lab, item);
  const { origin, group } = context;
  return origin
    ? gitFiles(lab, origin, new Set([...group.units, ...group.crons].map(({ name }) => name)))
    : liveFiles(lab, context);
}
