import type { Inside } from '@labstead/sdk';
import { workloads } from './act/rollout.ts';
import { type AnyLab, find } from './api/client.ts';
import type { Raw, Texts, Thing } from './api/objects.ts';
import { resources } from './api/resources.ts';
import { runningPodFor, type Target } from './target.ts';

const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (char) => char.charCodeAt(0)));

export class Sources {
  #lab: AnyLab;
  #space: string;
  #known = new Map<string, Promise<Texts>>();

  constructor(lab: AnyLab, space: string) {
    this.#lab = lab;
    this.#space = space;
  }

  read(type: 'secret' | 'config', name: string): Promise<Texts> {
    const key = `${type}/${name}`;
    const known = this.#known.get(key);
    if (known) return known;
    const reading = this.#load(type, name);
    this.#known.set(key, reading);
    return reading;
  }

  async #load(type: 'secret' | 'config', name: string): Promise<Texts> {
    const resource = type === 'secret' ? resources.secrets : resources.configMaps;
    const found: Thing | undefined = await find(this.#lab, resource, this.#space, name).catch(() => undefined);
    const entries = Object.entries(found?.data ?? {});
    return Object.fromEntries(type === 'secret' ? entries.map(([key, value]) => [key, decode(value)]) : entries);
  }
}

export async function variablesOf(sources: Sources, container: Raw): Promise<Texts> {
  const values: Texts = {};
  for (const { secretRef, configMapRef, prefix = '' } of container?.envFrom ?? []) {
    const ref = secretRef ?? configMapRef;
    const data = await sources.read(secretRef ? 'secret' : 'config', ref.name);
    for (const [key, value] of Object.entries(data)) values[`${prefix}${key}`] = value;
  }
  for (const { name, value, valueFrom } of container?.env ?? []) {
    const { secretKeyRef, configMapKeyRef } = valueFrom ?? {};
    const ref = secretKeyRef ?? configMapKeyRef;
    const found = ref ? (await sources.read(secretKeyRef ? 'secret' : 'config', ref.name))[ref.key] : value;
    if (found !== undefined)
      values[name] = String(found).replace(/\$\((\w+)\)/g, (all, other: string) => values[other] ?? all);
  }
  return values;
}

export async function inspect(lab: AnyLab, { item }: { item: Target }): Promise<Inside> {
  const { unit, pod, container } = await runningPodFor(lab, item);
  const resource = workloads[unit.kind];
  const thing = resource
    ? await find(lab, resource, unit.space, unit.name)
    : await find(lab, resources.pods, pod.space, pod.name);
  const template = resource ? thing?.spec?.template : thing;
  const found = (template?.spec?.containers ?? []).find(({ name }: { name: string }) => name === container);
  return {
    variables: await variablesOf(new Sources(lab, unit.space), found),
    labels: {
      ...template?.metadata?.labels,
      ...template?.metadata?.annotations,
      ...thing?.metadata.labels,
      ...thing?.metadata.annotations,
    },
  };
}
