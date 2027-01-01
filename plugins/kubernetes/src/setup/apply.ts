import { type Change, HostError, type Setup, type SetupFault } from '@labstead/sdk';
import { type ChartFile, upgradeRelease } from '../act/helm.ts';
import { waitReady } from '../act/rollout.ts';
import { mergeThing, putThing, removeThing, resourceFor } from '../api/any.ts';
import { type AnyLab, explain, find, messageOf } from '../api/client.ts';
import type { Raw, Thing } from '../api/objects.ts';
import { groupFor, podFor, type Target } from '../target.ts';
import { cleanManifest } from './manifest.ts';
import { HELM_FILE } from './plan.ts';

const parseAll = async (lab: AnyLab, text: string): Promise<Thing[]> =>
  text.trim() === ''
    ? []
    : (await lab.yaml.parse<Raw[]>(text, { all: true })).filter((thing) => thing?.kind && thing.metadata?.name);
const idOf = ({ kind, metadata }: Thing) => `${kind}/${metadata.namespace ?? ''}/${metadata.name}`;

async function assertSame(lab: AnyLab, before: Thing[]): Promise<void> {
  for (const thing of before) {
    const resource = await resourceFor(lab, thing);
    const now = await find(lab, resource, thing.metadata.namespace, thing.metadata.name);
    if (!now) continue;
    const text = await lab.yaml.write(cleanManifest({ ...now, apiVersion: thing.apiVersion, kind: thing.kind }));
    if (text !== (await lab.yaml.write(thing)))
      throw new HostError('input', `${thing.metadata.name} was changed by someone else in the meantime. Open it again`);
  }
}

export async function applyFiles(lab: AnyLab, files: Change[], space: string): Promise<void> {
  for (const { path, before, after, repo } of files) {
    if (repo) throw new HostError('input', `${path} is managed in git and is changed there`);
    const [, releaseSpace, release] = HELM_FILE.exec(path) ?? [];
    if (releaseSpace && release) {
      await upgradeRelease(lab, { space: releaseSpace, name: release }, await lab.yaml.parse<ChartFile>(after));
      continue;
    }
    const old = await parseAll(lab, before);
    const next = (await parseAll(lab, after)).map((thing) => withSpace(thing, space));
    await assertSame(lab, old);
    for (const thing of next) {
      lab.step(`${thing.kind} ${thing.metadata.name} is changing…`);
      await putThing(lab, thing);
      lab.print(`${thing.kind} ${thing.metadata.name} changed`);
    }
    const kept = new Set(next.map(idOf));
    for (const thing of old) if (!kept.has(idOf(thing))) await removeThing(lab, thing);
  }
}

const clusterWide =
  /^(Namespace|Node|PersistentVolume|StorageClass|IngressClass|ClusterRole|ClusterRoleBinding|CustomResourceDefinition|PriorityClass|ClusterIssuer)$/;
export const withSpace = (thing: Thing, space: string): Thing =>
  thing.metadata.namespace || clusterWide.test(thing.kind ?? '')
    ? thing
    : { ...thing, metadata: { ...thing.metadata, namespace: space } };

async function waitFor(lab: AnyLab, item: Target, since: number): Promise<void> {
  if (item.kind === 'part') {
    const { unit } = await podFor(lab, item).catch(() => ({ unit: undefined }));
    if (unit) await waitReady(lab, unit, { since });
    return;
  }
  const { group } = await groupFor(lab, item);
  for (const unit of group.units) if (!unit.stopped) await waitReady(lab, unit, { since });
}

export async function applySetup(
  lab: AnyLab,
  { item, files }: { item: Target; change: Partial<Setup>; files: Change[] },
): Promise<void> {
  const since = Date.now();
  const unit = item.kind === 'part' ? (await podFor(lab, item)).unit : undefined;
  const space = unit?.space ?? (await groupFor(lab, item)).group.space;
  await applyFiles(lab, files, space);
  if (unit) await waitReady(lab, unit, { since });
  else await waitFor(lab, item, since);
}

export async function afterSetup(lab: AnyLab, { item }: { item: Target; files: Change[] }): Promise<void> {
  lab.step('Waiting until the new version runs…');
  await waitFor(lab, item, Date.now() - 60_000);
}

const lineOf = (text: string, message: string): number | undefined => {
  const [, given] = /\bline (\d+)/.exec(message) ?? [];
  if (given) return Number(given);
  const [, path = ''] =
    /: (?:Invalid value|[\w.[\]]+): |is invalid: ([\w.[\]]+):|unknown field "([^"]+)"/.exec(message) ?? [];
  const key = (path || (/unknown field "([^"]+)"/.exec(message)?.[1] ?? '')).split('.').pop()?.replace(/\[.*$/, '');
  if (!key) return undefined;
  const line = text.split('\n').findIndex((one) => new RegExp(`^\\s*(- )?${key}:`).test(one));
  return line < 0 ? undefined : line + 1;
};

export async function checkFiles(
  lab: AnyLab,
  { item, files }: { item: Target; files: Change[] },
): Promise<SetupFault[]> {
  const { group } = await groupFor(lab, item).catch(() => ({ group: undefined }));
  const faults: SetupFault[] = [];
  const blame = (path: string, text: string, message: string) => {
    const line = lineOf(text, message);
    faults.push({ path, ...(line ? { line } : {}), text: message });
  };
  for (const { path, after } of files) {
    if (!/\.ya?ml$/.test(path) || after === '') continue;
    let things: Thing[];
    try {
      things = await parseAll(lab, after);
    } catch (error) {
      blame(path, after, messageOf(error));
      continue;
    }
    for (const thing of things) {
      if (!thing.apiVersion || /^kustomize\.config\.k8s\.io/.test(thing.apiVersion) || thing.kind === 'Kustomization')
        continue;
      const placed = withSpace(thing, group?.space ?? 'default');
      try {
        await mergeThing(lab, placed, { dry: true });
      } catch (error) {
        const message = messageOf(explain(error));
        if (!/namespaces? "[^"]+" not found/.test(message)) blame(path, after, message);
      }
    }
  }
  return faults;
}
