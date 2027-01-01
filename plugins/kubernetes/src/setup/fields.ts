import { HostError, type Json, type Setup, type YamlEdit } from '@labstead/sdk';
import type { Raw } from '../api/objects.ts';
import { amountOf, writeBytes, writeCores } from '../api/quantity.ts';

type Path = YamlEdit['path'];
const SECOND = 1000;
const HOST = 'kubernetes.io/hostname';
const ARCH = 'kubernetes.io/arch';

export const set = (path: Path, value: Json): YamlEdit => ({ path, value });
export const drop = (path: Path): YamlEdit => ({ path, remove: true });

const probes = ['livenessProbe', 'readinessProbe'] as const;
const periodOf = (probe: Raw) => (probe?.periodSeconds ?? 10) * SECOND;
export const waitOf = (container: Raw): number | null => {
  const probe = container?.livenessProbe ?? container?.readinessProbe;
  return probe ? periodOf(probe) * (probe.failureThreshold ?? 3) : null;
};

export function resourceEdits(path: Path, current: Raw, change: Partial<Setup>): YamlEdit[] {
  const { limits = {}, requests = {} } = current ?? {};
  const edits: YamlEdit[] = [];
  const put = (type: 'limits' | 'requests', name: string, value: string | null) => {
    const known = (type === 'limits' ? limits : requests)[name] !== undefined;
    if (value !== null) edits.push(set([...path, type, name], value));
    else if (known) edits.push(drop([...path, type, name]));
  };
  if (change.memory !== undefined) {
    put('limits', 'memory', change.memory === null ? null : writeBytes(change.memory));
    const reserved = change.reserved === undefined ? amountOf(requests.memory) : change.reserved;
    if (change.memory !== null && reserved && reserved > change.memory)
      put('requests', 'memory', writeBytes(change.memory));
  }
  if (change.reserved !== undefined) {
    const limit = change.memory === undefined ? amountOf(limits.memory) : change.memory;
    const wanted = change.reserved !== null && limit ? Math.min(change.reserved, limit) : change.reserved;
    put('requests', 'memory', wanted === null ? null : writeBytes(wanted));
  }
  if (change.cpu !== undefined) {
    put('limits', 'cpu', change.cpu === null ? null : writeCores(change.cpu));
    const asked = amountOf(requests.cpu);
    if (change.cpu !== null && asked && asked > change.cpu) put('requests', 'cpu', writeCores(change.cpu));
  }
  return edits;
}

export function probeEdits(path: Path, container: Raw, wait: number | null): YamlEdit[] {
  const present = probes.filter((name) => container?.[name]);
  if (present.length === 0) throw new HostError('input', 'The app has no health check to change');
  if (wait === null) return present.map((name) => drop([...path, name]));
  return present.map((name) =>
    set([...path, name, 'failureThreshold'], Math.max(1, Math.round(wait / periodOf(container[name])))),
  );
}

export function variableEdits(
  path: Path,
  container: Raw,
  variables: NonNullable<Setup['variables']>,
  given: ReadonlyMap<string, string>,
): YamlEdit[] {
  const now = new Map<string, Raw>((container?.env ?? []).map((one: Raw) => [one.name, one]));
  const edits: YamlEdit[] = [];
  const wanted = new Set(variables.map(({ name }) => name));
  for (const name of now.keys()) if (!wanted.has(name)) edits.push(drop([...path, 'env', { name }]));
  for (const { name, value } of variables) {
    if (value === undefined) continue;
    const before = now.get(name);
    if (
      before
        ? before.value === value || (before.value === undefined && !before.valueFrom && value === '')
        : given.get(name) === value
    )
      continue;
    if (before?.valueFrom && given.get(name) === value) continue;
    edits.push(
      before ? set([...path, 'env', { name }], { name, value }) : set([...path, 'env', { name }], { name, value }),
    );
  }
  return edits;
}

export interface Place {
  name: string;
  arch: string;
  labels: Record<string, string>;
}

const fitsTerm = ({ matchExpressions = [] }: Raw, labels: Record<string, string>) =>
  matchExpressions.every(({ key, operator, values = [] }: { key: string; operator: string; values?: string[] }) => {
    const value = labels[key];
    if (operator === 'In') return value !== undefined && values.includes(value);
    if (operator === 'NotIn') return value === undefined || !values.includes(value);
    if (operator === 'Exists') return value !== undefined;
    return operator === 'DoesNotExist' ? value === undefined : true;
  });

const requiredOf = (pod: Raw): Raw[] | undefined =>
  pod?.affinity?.nodeAffinity?.requiredDuringSchedulingIgnoredDuringExecution?.nodeSelectorTerms;

export function placesFor(pod: Raw, places: Place[]): string[] {
  const selector = Object.entries((pod?.nodeSelector ?? {}) as Record<string, string>);
  const terms = requiredOf(pod);
  return places
    .filter(
      ({ labels }) =>
        selector.every(([key, value]) => labels[key] === value) &&
        (!terms || terms.some((term) => fitsTerm(term, labels))),
    )
    .map(({ name }) => name);
}

export function machineEdits(path: Path, pod: Raw, wanted: string[], places: Place[]): YamlEdit[] {
  if (wanted.length === 0) throw new HostError('input', 'The app needs at least one machine');
  const edits: YamlEdit[] = [];
  const selector = { ...(pod?.nodeSelector ?? {}) } as Record<string, string>;
  const hosts = places.filter(({ name }) => wanted.includes(name)).map(({ name, labels }) => labels[HOST] ?? name);
  const ownKeys = [HOST, ARCH];
  const terms = requiredOf(pod);
  const otherTerms = (terms ?? []).map((term) => ({
    ...term,
    matchExpressions: (term.matchExpressions ?? []).filter(({ key }: { key: string }) => !ownKeys.includes(key)),
  }));
  const archs = new Set(places.filter(({ name }) => wanted.includes(name)).map(({ arch }) => arch));
  const ofArch = places.filter(({ arch }) => archs.has(arch));
  const everywhere = wanted.length === places.length;
  const wholeArch = !everywhere && archs.size === 1 && ofArch.length === wanted.length;

  const rest = Object.fromEntries(Object.entries(selector).filter(([key]) => !ownKeys.includes(key)));
  const nextSelector: Record<string, string> = everywhere
    ? rest
    : wholeArch
      ? { ...rest, [ARCH]: [...archs][0]! }
      : hosts.length === 1
        ? { ...rest, [HOST]: hosts[0]! }
        : rest;
  if (JSON.stringify(nextSelector) !== JSON.stringify(selector))
    edits.push(
      Object.keys(nextSelector).length === 0
        ? drop([...path, 'nodeSelector'])
        : set([...path, 'nodeSelector'], nextSelector),
    );

  const needsTerm = !everywhere && !wholeArch && hosts.length > 1;
  const mine = needsTerm ? [{ key: HOST, operator: 'In', values: hosts }] : [];
  const nextTerms = (otherTerms.length > 0 ? otherTerms : [{ matchExpressions: [] }])
    .map((term) => ({ ...term, matchExpressions: [...term.matchExpressions, ...mine] }))
    .filter((term) => term.matchExpressions.length > 0 || term.matchFields);
  const required = [...path, 'affinity', 'nodeAffinity', 'requiredDuringSchedulingIgnoredDuringExecution'];
  if (nextTerms.length > 0) {
    if (JSON.stringify(nextTerms) !== JSON.stringify(terms))
      edits.push(set([...required, 'nodeSelectorTerms'], nextTerms as unknown as Json));
  } else if (terms) {
    const { nodeAffinity, ...others } = pod.affinity;
    const { requiredDuringSchedulingIgnoredDuringExecution: _gone, ...preferred } = nodeAffinity;
    if (Object.keys(preferred).length > 0) edits.push(drop(required));
    else
      edits.push(drop(Object.keys(others).length > 0 ? [...path, 'affinity', 'nodeAffinity'] : [...path, 'affinity']));
  }
  return edits;
}

export function workloadEdits(
  thing: Raw,
  container: string,
  change: Partial<Setup>,
  places: Place[],
  given: ReadonlyMap<string, string>,
): YamlEdit[] {
  const podPath: Path = ['spec', 'template', 'spec'];
  const pod = thing.spec?.template?.spec ?? {};
  const now = (pod.containers ?? []).find(({ name }: { name: string }) => name === container) ?? {};
  const path: Path = [...podPath, 'containers', { name: container }];
  return [
    ...(change.image && change.image !== now.image ? [set([...path, 'image'], change.image)] : []),
    ...resourceEdits([...path, 'resources'], now.resources, change),
    ...(change.wait !== undefined ? probeEdits(path, now, change.wait) : []),
    ...(change.replicas !== undefined ? [set(['spec', 'replicas'], change.replicas)] : []),
    ...(change.machines ? machineEdits(podPath, pod, change.machines, places) : []),
    ...(change.variables ? variableEdits(path, now, change.variables, given) : []),
  ];
}
