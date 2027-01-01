import { HostError } from '@labstead/sdk';
import type { NasLab } from './options.ts';

const PATH = '/graphql';
const MOST_ROUNDS = 6;
const OLD = 'This Unraid has no API. Unraid 7.2 or newer is needed, or the plugin Unraid Connect';

export interface Wanted {
  [field: string]: true | Wanted;
}
interface Fault {
  message: string;
  path?: (string | number)[];
  locations?: { line: number; column: number }[];
  extensions?: { code?: string };
}
interface Reply<T> {
  data?: T | null;
  errors?: Fault[];
}
interface Drawn {
  text: string;
  paths: string[][];
}

const unknown = new Map<string, Set<string>>();

export function draw(wanted: Wanted, without: ReadonlySet<string> = new Set()): Drawn {
  const lines = ['query {'];
  const paths: string[][] = [[]];
  const leaves = (fields: Wanted, above: string[]): boolean =>
    Object.entries(fields).some(([field, inner]) => {
      const path = [...above, field];
      return !without.has(path.join('.')) && (inner === true || leaves(inner, path));
    });
  const add = (fields: Wanted, above: string[]) => {
    for (const [field, inner] of Object.entries(fields)) {
      const path = [...above, field];
      if (without.has(path.join('.')) || (inner !== true && !leaves(inner, path))) continue;
      const indent = '  '.repeat(path.length);
      paths.push(path);
      if (inner === true) {
        lines.push(indent + field);
        continue;
      }
      lines.push(`${indent}${field} {`);
      add(inner, path);
      paths.push(path);
      lines.push(`${indent}}`);
    }
  };
  add(wanted, []);
  return { text: [...lines, '}'].join('\n'), paths };
}

const isUnknownField = ({ message }: Fault) => /^Cannot query field/.test(message);
export const isTooOld = (error: unknown) => error instanceof HostError && isUnknownField(error);

function explain({ message, extensions }: Fault): HostError {
  const code = extensions?.code;
  if (code === 'UNAUTHENTICATED' || /invalid csrf token|no user session|api key/i.test(message))
    return new HostError('login', 'The API key is wrong');
  if (code === 'FORBIDDEN' || /forbidden|permission/i.test(message))
    return new HostError('denied', 'The API key may not do this');
  return new HostError('service', message.slice(0, 300));
}

async function send<T>(lab: NasLab, body: object, timeout = '30s'): Promise<Reply<T>> {
  const answer = await lab.post<Reply<T>>(PATH, body, { ok: [400], timeout }).catch((error: unknown) => {
    throw error instanceof HostError && error.code === 'missing' ? new HostError('answer', OLD) : error;
  });
  if (typeof answer !== 'object' || answer === null || !('data' in answer || 'errors' in answer))
    throw new HostError('answer', OLD);
  return answer;
}

export async function ask<T>(lab: NasLab, name: string, wanted: Wanted): Promise<Partial<T>> {
  const without = unknown.get(name) ?? new Set<string>();
  unknown.set(name, without);
  for (let round = 0; ; round++) {
    const { text, paths } = draw(wanted, without);
    if (paths.length === 1) return {};
    const { data, errors = [] } = await send<T>(lab, { query: text });
    const missing = errors.filter(isUnknownField);
    if (missing.length > 0 && round < MOST_ROUNDS) {
      for (const { locations } of missing) {
        const path = paths[(locations?.[0]?.line ?? 0) - 1];
        if (path && path.length > 0) without.add(path.join('.'));
      }
      continue;
    }
    const given = Object.values(data ?? {}).some((value) => value !== null);
    if (!given && errors[0]) throw explain(errors[0]);
    for (const { message, path } of errors) lab.log(path?.join('.') ?? name, message);
    return data ?? {};
  }
}

export async function change(
  lab: NasLab,
  text: string,
  variables: Record<string, unknown> = {},
  timeout?: string,
): Promise<unknown> {
  const { data, errors } = await send<Record<string, unknown>>(lab, { query: text, variables }, timeout);
  if (errors?.[0]) throw explain(errors[0]);
  return data;
}

export const bareId = (id: string) => id.slice(id.indexOf(':') + 1);
