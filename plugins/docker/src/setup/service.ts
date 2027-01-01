import { resolvePath } from '../host/files.ts';
import { readDotenv } from './dotenv.ts';
import { fillAll, interpolate } from './interpolate.ts';
import { envFilesOf, type Plain, type Project, type Source } from './project.ts';

export type EnvEntry = [name: string, value: string | null];

export function envEntries(environment: unknown): EnvEntry[] {
  if (Array.isArray(environment))
    return environment.map((line) => {
      const text = String(line);
      const split = text.indexOf('=');
      return split < 0 ? [text, null] : [text.slice(0, split), text.slice(split + 1)];
    });
  return Object.entries((environment ?? {}) as Plain).map(([name, value]) => [
    name,
    value === null ? null : String(value),
  ]);
}

const mergeEnv = (one: unknown, two: unknown) => Object.fromEntries([...envEntries(one), ...envEntries(two)]);
const keyed = new Set(['environment', 'labels', 'extra_hosts', 'sysctls']);
const lists = new Set([
  'ports',
  'volumes',
  'devices',
  'env_file',
  'expose',
  'cap_add',
  'cap_drop',
  'security_opt',
  'dns',
  'tmpfs',
  'secrets',
  'configs',
  'profiles',
]);

const isPlain = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const asList = (value: unknown) =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];

function mergeDeep(one: Plain, two: Plain): Plain {
  const merged = { ...one };
  for (const [key, value] of Object.entries(two))
    merged[key] = isPlain(merged[key]) && isPlain(value) ? mergeDeep(merged[key], value) : value;
  return merged;
}

export function mergeService(one: Plain, two: Plain): Plain {
  const merged = { ...one };
  for (const [key, value] of Object.entries(two)) {
    if (keyed.has(key)) merged[key] = mergeEnv(merged[key], value);
    else if (lists.has(key)) merged[key] = [...asList(merged[key]), ...asList(value)];
    else merged[key] = isPlain(merged[key]) && isPlain(value) ? mergeDeep(merged[key], value) : value;
  }
  return merged;
}

const bodyIn = ({ value }: Source, service: string): Plain | undefined => {
  const services = (value.services ?? {}) as Record<string, Plain | null>;
  return Object.hasOwn(services, service) ? (services[service] ?? {}) : undefined;
};

export const definedIn = (project: Project, service: string): Source[] =>
  project.sources.filter((source) => isRoot(project, source) && bodyIn(source, service));

function isRoot({ entries, sources }: Project, source: Source): boolean {
  if (entries.includes(source.path)) return true;
  return sources.some(({ value, base }) =>
    asList(value.include).some((one) =>
      asList(isPlain(one) ? one.path : one).some((path) => resolvePath(base, String(path)) === source.path),
    ),
  );
}

function extended(project: Project, source: Source, body: Plain, path: string[]): Plain {
  const parent = body.extends as { file?: string; service?: string } | string | undefined;
  if (!parent) return body;
  const name = typeof parent === 'string' ? parent : parent.service;
  const file =
    typeof parent === 'object' && parent.file
      ? resolvePath(source.base, interpolate(parent.file, project.values).text)
      : source.path;
  const key = `${file} ${name}`;
  const from = project.sources.find((one) => one.path === file);
  const base = from && name ? bodyIn(from, name) : undefined;
  const { extends: _extends, ...own } = body;
  if (!from || !base || path.includes(key)) return own;
  const {
    depends_on: _needs,
    links: _links,
    volumes_from: _volumes,
    ...inherited
  } = extended(project, from, base, [...path, key]);
  return mergeService(inherited, own);
}

export function rawService(project: Project, service: string): Plain | undefined {
  const found = definedIn(project, service);
  return found.length === 0
    ? undefined
    : found.map((source) => extended(project, source, bodyIn(source, service)!, [])).reduce(mergeService);
}

export interface Resolved {
  body: Plain;
  env: Map<string, { value: string; from: string; raw?: string }>;
  missing: string[];
}

export function resolveService(project: Project, service: string): Resolved | undefined {
  const raw = rawService(project, service);
  if (!raw) return undefined;
  const missing: string[] = [];
  const base = definedIn(project, service)[0]!.base;
  const env: Resolved['env'] = new Map();
  for (const { path } of envFilesOf(raw, base, project.values)) {
    const file = project.envFiles.find((one) => one.path === path);
    for (const { name, value } of readDotenv(file?.text ?? ''))
      env.set(name, { value: interpolate(value, project.values).text, from: path });
  }
  for (const [name, value] of envEntries(raw.environment)) {
    if (value === null) {
      if (project.values[name] !== undefined) env.set(name, { value: project.values[name], from: 'environment' });
      continue;
    }
    const filled = interpolate(value, project.values);
    missing.push(...filled.missing);
    env.set(name, { value: filled.text, from: 'environment', raw: value });
  }
  const { environment: _environment, ...rest } = raw;
  return {
    body: {
      ...fillAll(rest, project.values, missing),
      environment: Object.fromEntries([...env].map(([name, { value }]) => [name, value])),
    },
    env,
    missing,
  };
}

export const serviceNames = (project: Project): string[] => [
  ...new Set(
    project.sources
      .filter((source) => isRoot(project, source))
      .flatMap(({ value }) => Object.keys(value.services ?? {})),
  ),
];

const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable);
  if (!isPlain(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stable(value[key])]),
  );
};
export const same = (one: unknown, two: unknown) => JSON.stringify(stable(one)) === JSON.stringify(stable(two));

export function changedServices(before: Project, after: Project): string[] {
  const names = new Set([...serviceNames(before), ...serviceNames(after)]);
  return [...names].filter((name) => !same(resolveService(before, name)?.body, resolveService(after, name)?.body));
}
