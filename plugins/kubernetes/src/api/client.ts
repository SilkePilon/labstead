import { HostError, HttpError, type Lab, type RequestOptions } from '@labstead/sdk';
import type { List, Raw, Thing } from './objects.ts';
import { pathOf, type Resource } from './resources.ts';

export type AnyLab = Lab<Raw, Raw, Raw>;

const PAGE = 100;

export const statusOf = (error: unknown): number | undefined => (error instanceof HttpError ? error.status : undefined);

export function messageOf(error: unknown): string {
  if (error instanceof HttpError) {
    try {
      const { message } = JSON.parse(error.text) as { message?: string };
      if (message) return message;
    } catch {
      return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

const forbidden = /cannot (\w+) resource "([^"]+)"(?: in API group "[^"]*")?(?: in the namespace "([^"]+)")?/;

export function explain(error: unknown): Error {
  const text = messageOf(error);
  if (statusOf(error) === 403) {
    const [, verb, resource, space] = forbidden.exec(text) ?? [];
    const what =
      verb && resource
        ? `The service account may not ${verb} ${resource}${space ? ` in ${space}` : ''}`
        : `Not allowed: ${text}`;
    return new HostError('denied', what);
  }
  if (error instanceof HttpError) return new HostError(error.code, text);
  return error instanceof Error ? error : new Error(text);
}

export async function clear<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw explain(error);
  }
}

export async function maybe<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (error) {
    if (statusOf(error) === 404) return undefined;
    throw error;
  }
}

export interface ListOptions {
  space?: string | undefined;
  labels?: string | undefined;
  fields?: string | undefined;
  headers?: Record<string, string> | undefined;
}

const querying = ({ labels, fields }: ListOptions) => ({
  ...(labels ? { labelSelector: labels } : {}),
  ...(fields ? { fieldSelector: fields } : {}),
});

export async function eachPage<T = Thing>(
  lab: AnyLab,
  resource: Resource,
  options: ListOptions,
  take: (items: T[]) => void,
): Promise<string> {
  let token: string | undefined;
  for (;;) {
    const query = { ...querying(options), limit: PAGE, ...(token ? { continue: token } : {}) };
    const request: RequestOptions = { query, ...(options.headers ? { headers: options.headers } : {}) };
    const page: List<T> = await lab.get(pathOf(resource, options.space), request);
    take(page.items ?? []);
    token = page.metadata.continue || undefined;
    if (!token) return page.metadata.resourceVersion ?? '';
  }
}

export async function listAll<T = Thing>(lab: AnyLab, resource: Resource, options: ListOptions = {}): Promise<T[]> {
  const all: T[] = [];
  await eachPage<T>(lab, resource, options, (items) => all.push(...items));
  return all;
}

export const read = <T = Thing>(lab: AnyLab, resource: Resource, space: string | undefined, name: string): Promise<T> =>
  clear(lab.get<T>(pathOf(resource, space, name)));

export const find = <T = Thing>(lab: AnyLab, resource: Resource, space: string | undefined, name: string) =>
  clear(maybe(lab.get<T>(pathOf(resource, space, name))));

const patchTypes = {
  strategic: 'application/strategic-merge-patch+json',
  merge: 'application/merge-patch+json',
  json: 'application/json-patch+json',
} as const;

export const change = <T = Thing>(
  lab: AnyLab,
  path: string,
  patch: unknown,
  type: keyof typeof patchTypes = 'strategic',
): Promise<T> => clear(lab.patch<T>(path, patch, { headers: { 'content-type': patchTypes[type] } }));

export const MANAGER = 'labstead';

export const applyThing = (lab: AnyLab, path: string, thing: Thing, dry = false): Promise<Thing> =>
  clear(
    lab
      .fetch(path, {
        method: 'PATCH',
        query: { fieldManager: MANAGER, force: true, ...(dry ? { dryRun: 'All' } : {}) },
        headers: { 'content-type': 'application/apply-patch+yaml' },
        body: JSON.stringify(thing),
        ok: [200, 201],
      })
      .then(async (answer) => {
        if (answer.ok) return answer.json<Thing>();
        throw new HttpError(answer.status, undefined, await answer.text());
      }),
  );
