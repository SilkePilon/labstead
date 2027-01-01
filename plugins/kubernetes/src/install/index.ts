import { type AppPlan, type Change, HostError, type YamlEdit } from '@labstead/sdk';
import { removeRelease } from '../act/helm.ts';
import { waitReady, workloads } from '../act/rollout.ts';
import { removeClaim } from '../act/storage.ts';
import { putThing, removeThing } from '../api/any.ts';
import { type AnyLab, clear, find, maybe } from '../api/client.ts';
import type { Raw, Thing } from '../api/objects.ts';
import { pathOf, type ResourceId, resources } from '../api/resources.ts';
import { join } from '../gitops/repo.ts';
import { originOf } from '../gitops/source.ts';
import { theCluster } from '../live/cluster.ts';
import { groupedNow, groupFor, localId, type Target } from '../target.ts';
import { findLayout, type Layout, usesGitops } from './layout.ts';
import { planRemove } from './leave.ts';
import { type Made, makeManifests, nameOf } from './manifests.ts';

const SECRETS = 'secrets.yaml';

const writeAll = async (lab: AnyLab, things: Thing[]): Promise<string> =>
  (await Promise.all(things.map((thing) => lab.yaml.write(thing))))
    .map((text) => text.trimEnd())
    .join('\n---\n')
    .concat('\n');

async function intoGit(lab: AnyLab, layout: Layout, id: string, files: Made[]): Promise<Change[]> {
  const { repo, entry, list, kustomized } = layout;
  const common = { repo: repo.url, ...(repo.ref ? { branch: repo.ref } : {}) };
  const folder = layout.folder(id);
  if ((await repo.tree(folder).catch(() => [])).length > 0)
    throw new HostError('input', `${folder} already exists in the repository`);
  const changes: Change[] = await Promise.all(
    files.map(async ({ name, things }) => ({
      path: join(folder, `${name}.yaml`),
      before: '',
      after: await writeAll(lab, things),
      ...common,
    })),
  );
  if (kustomized) {
    const body = {
      apiVersion: 'kustomize.config.k8s.io/v1beta1',
      kind: 'Kustomization',
      resources: files.map(({ name }) => `${name}.yaml`),
    };
    changes.push({
      path: join(folder, 'kustomization.yaml'),
      before: '',
      after: await lab.yaml.write(body),
      ...common,
    });
  }
  if (entry) {
    const thing = await lab.yaml.parse<Raw>(entry.text);
    const edits: YamlEdit[] = [{ path: ['metadata', 'name'], value: id }];
    if (layout.by === 'argocd') {
      edits.push(
        { path: ['spec', 'source', 'path'], value: folder },
        { path: ['spec', 'destination', 'namespace'], value: id },
      );
      if (thing.metadata?.labels) edits.push({ path: ['metadata', 'labels'], remove: true });
    } else {
      const dotted = String(thing.spec?.path ?? '').startsWith('./');
      edits.push({ path: ['spec', 'path'], value: `${dotted ? './' : ''}${folder}` });
      if (thing.spec?.targetNamespace) edits.push({ path: ['spec', 'targetNamespace'], value: id });
    }
    changes.push({ path: entry.path(id), before: '', after: await lab.yaml.edit(entry.text, edits), ...common });
  }
  if (list) {
    const { resources: known = [] } = await lab.yaml.parse<Raw>(list.text);
    changes.push({
      path: list.path,
      before: list.text,
      after: await lab.yaml.edit(list.text, [{ path: ['resources'], value: [...known, list.entry(id)] }]),
      ...common,
    });
  }
  return changes;
}

export async function planInstall(
  lab: AnyLab,
  { machine, app }: { machine?: Target; app: AppPlan },
): Promise<{ files: Change[]; warnings: string[] }> {
  const grouped = await groupedNow(lab);
  const { snapshot } = theCluster();
  const id = nameOf(app.id);
  if (grouped.groups.some(({ space, base }) => space === id && base === id))
    throw new HostError('input', `There is already an app in the namespace ${id}`);
  const { files, secrets, warnings } = makeManifests(app, snapshot, machine && localId(lab, machine));
  const layout = usesGitops(grouped) ? await findLayout(lab, grouped) : undefined;
  if (usesGitops(grouped) && !layout)
    warnings.push(
      'The layout of the repository was not recognized, so the app is installed in the cluster without git',
    );
  const hidden: Change[] =
    secrets.length > 0 ? [{ path: `${id}/${SECRETS}`, before: '', after: await writeAll(lab, secrets) }] : [];
  if (layout) {
    if (hidden.length > 0) warnings.push('Passwords are kept in a Secret in the cluster, not in git');
    return { files: [...(await intoGit(lab, layout, id, files)), ...hidden], warnings };
  }
  const plain = await Promise.all(
    files.map(async ({ name, things }) => ({
      path: `${id}/${name}.yaml`,
      before: '',
      after: await writeAll(lab, things),
    })),
  );
  return { files: [...plain, ...hidden], warnings };
}

export async function install(
  lab: AnyLab,
  { app, files }: { machine?: Target; app: AppPlan; files: Change[] },
): Promise<void> {
  const id = nameOf(app.id);
  const own = files.filter(({ repo, after }) => !repo && after);
  const inGit = own.length < files.length;
  const things = (await Promise.all(own.map(({ after }) => lab.yaml.parse<Thing[]>(after, { all: true }))))
    .flat()
    .filter((thing) => thing?.kind);
  const order = (thing: Thing) =>
    thing.kind === 'Namespace' ? 0 : /Secret|ConfigMap|PersistentVolumeClaim/.test(thing.kind!) ? 1 : 2;
  if (things.length > 0) await ensureSpace(lab, id);
  for (const thing of things.sort((a, b) => order(a) - order(b))) {
    lab.step(`${thing.kind} ${thing.metadata.name} is being created…`);
    await putThing(lab, thing);
    lab.print(`${thing.kind} ${thing.metadata.name} created`);
  }
  const since = Date.now();
  for (const { name } of app.services) {
    const unit = { kind: 'Deployment' as const, space: id, name: nameOf(name) };
    for (let turn = 0; inGit && turn < 150; turn++) {
      if (await find(lab, resources.deployments, id, unit.name)) break;
      if (turn === 0) lab.step('Waiting for the sync…');
      await lab.sleep(2000);
    }
    await waitReady(lab, unit, { since });
  }
}

async function ensureSpace(lab: AnyLab, name: string): Promise<void> {
  if (await find(lab, resources.namespaces, undefined, name)) return;
  await clear(lab.post(pathOf(resources.namespaces), { apiVersion: 'v1', kind: 'Namespace', metadata: { name } }));
}

export async function uninstall(lab: AnyLab, { item, data }: { item: Target; data: boolean }): Promise<void> {
  const { group, grouped } = await groupFor(lab, item);
  const { snapshot } = theCluster();
  if (group.bundled) throw new HostError('input', `${item.name} is part of the cluster`);
  if (group.gitops && (await originOf(lab, group.gitops).catch(() => undefined)))
    throw new HostError('input', `${item.name} is managed in git. Remove its files there`);
  const claims = new Set(group.units.flatMap((unit) => unit.claims));
  if (group.release) await removeRelease(lab, group.release);
  else {
    const keys = new Set(group.units.map(({ key }) => key));
    const mine = (space: string, service: string | undefined) =>
      grouped.behind.get(`${space}/${service}`)?.every(({ key }) => keys.has(key)) &&
      grouped.behind.get(`${space}/${service}`)!.length > 0;
    const doomed: [ResourceId, string][] = [
      ...snapshot.ingresses
        .filter(({ space, rules }) => space === group.space && rules.every(({ service }) => mine(space, service)))
        .map(({ name }): [ResourceId, string] => ['ingresses', name]),
      ...snapshot.httpRoutes
        .filter(({ space, rules }) => space === group.space && rules.every(({ service }) => mine(space, service)))
        .map(({ name }): [ResourceId, string] => ['httpRoutes', name]),
      ...snapshot.ingressRoutes
        .filter(({ space, rules }) => space === group.space && rules.every(({ service }) => mine(space, service)))
        .map(({ name }): [ResourceId, string] => ['ingressRoutes', name]),
      ...snapshot.services
        .filter(({ space, name }) => space === group.space && mine(space, name))
        .map(({ name }): [ResourceId, string] => ['services', name]),
      ...group.crons.map(({ name }): [ResourceId, string] => ['cronJobs', name]),
    ];
    for (const [id, name] of doomed)
      await clear(
        maybe(lab.delete(pathOf(resources[id], group.space, name), { query: { propagationPolicy: 'Background' } })),
      );
    for (const unit of group.units) {
      lab.step(`${unit.name} is being removed…`);
      const resource =
        workloads[unit.kind] ??
        (unit.kind === 'Cluster'
          ? resources.postgres
          : unit.kind === 'VirtualMachine'
            ? resources.machines
            : unit.kind === 'Pod'
              ? resources.pods
              : undefined);
      if (resource)
        await clear(
          maybe(lab.delete(pathOf(resource, unit.space, unit.name), { query: { propagationPolicy: 'Foreground' } })),
        );
      else if (unit.owner)
        await removeThing(lab, {
          apiVersion: unit.owner.apiVersion,
          kind: unit.owner.kind,
          metadata: { name: unit.owner.name, namespace: unit.space, uid: '' },
        });
      lab.print(`${unit.kind} ${unit.name} deleted`);
    }
  }
  if (!data) return;
  for (const name of claims) {
    await removeClaim(lab, group.space, name);
    lab.print(`PersistentVolumeClaim ${name} deleted`);
  }
  const own = await find(lab, resources.namespaces, undefined, group.space);
  const empty = grouped.groups.filter(({ space }) => space === group.space).length === 1 && group.space === group.base;
  if (own && empty) await clear(maybe(lab.delete(pathOf(resources.namespaces, undefined, group.space))));
}

export const installer = { on: ['machine'], plan: planInstall, install, remove: uninstall, planRemove };
