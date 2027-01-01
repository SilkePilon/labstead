import { HostError } from '@labstead/sdk';
import { type AnyLab, applyThing, clear, find, maybe } from './client.ts';
import type { Thing } from './objects.ts';
import { pathOf, type Resource, resourceOf, splitApi } from './resources.ts';

const found = new Map<string, Resource>();

export async function resourceFor(lab: AnyLab, { apiVersion = 'v1', kind = '' }: Thing): Promise<Resource> {
  const { group, version } = splitApi(apiVersion);
  const known = resourceOf(group, kind) ?? found.get(`${apiVersion}/${kind}`);
  if (known) return { ...known, version };
  const base = group === '' ? `/api/${version}` : `/apis/${group}/${version}`;
  const list = await clear(maybe(lab.get<{ resources: { name: string; kind: string; namespaced: boolean }[] }>(base)));
  const entry = list?.resources.find((one) => one.kind === kind && !one.name.includes('/'));
  if (!entry) throw new HostError('input', `The cluster does not know ${kind} of ${apiVersion}`);
  const resource: Resource = { group, version, plural: entry.name, kind, spaced: entry.namespaced };
  found.set(`${apiVersion}/${kind}`, resource);
  return resource;
}

export const putThing = async (lab: AnyLab, thing: Thing, options: { dry?: boolean } = {}): Promise<void> => {
  const resource = await resourceFor(lab, thing);
  const { namespace, name } = thing.metadata;
  const query = options.dry ? { dryRun: 'All' } : {};
  const exists = await find(lab, resource, namespace, name);
  if (exists) await clear(lab.put(pathOf(resource, namespace, name), thing, { query }));
  else await clear(lab.post(pathOf(resource, namespace), thing, { query }));
};

export const mergeThing = async (lab: AnyLab, thing: Thing, options: { dry?: boolean } = {}): Promise<Thing> => {
  const resource = await resourceFor(lab, thing);
  return applyThing(lab, pathOf(resource, thing.metadata.namespace, thing.metadata.name), thing, options.dry);
};

export const removeThing = async (lab: AnyLab, thing: Thing): Promise<void> => {
  const resource = await resourceFor(lab, thing);
  await clear(
    maybe(
      lab.delete(pathOf(resource, thing.metadata.namespace, thing.metadata.name), {
        query: { propagationPolicy: 'Foreground' },
      }),
    ),
  );
};
