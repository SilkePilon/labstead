import { type FieldInfo, type Kind, type Lab, type Plugin, type RequestOptions, standardKinds } from '@labstead/sdk';
import { compile, fill, fillPath, type Scope } from './expression.ts';
import { asNumber, readTime } from './filters.ts';
import type { CollectSpec, FileSpec, ItemSpec, RequestSpec } from './spec.ts';

const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;
const requestParts = new Set<string>([...methods, 'query', 'headers', 'json', 'form']);
const numbers = new Set([
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
]);
const words = new Set(['text', 'version', 'address', 'logo', 'state', 'choice', 'ref', 'link']);

async function request(lab: Lab, spec: RequestSpec, scope: Scope): Promise<unknown> {
  const method = methods.find((name) => spec[name] !== undefined)!;
  const options: RequestOptions = { method: method.toUpperCase() };
  for (const part of ['query', 'headers', 'json', 'form'] as const) {
    if (spec[part] !== undefined) Object.assign(options, { [part]: fill(spec[part], scope) });
  }
  const path = spec[method]!;
  if (typeof path === 'string') return lab.get(fillPath(path, scope), options);
  const answers = Object.entries(path).map(
    async ([key, one]) => [key, await lab.get(fillPath(one, scope), options)] as const,
  );
  return Object.fromEntries(await Promise.all(answers));
}

function fit(value: unknown, field: FieldInfo | undefined): unknown {
  if (value === undefined || value === null || !field) return value ?? undefined;
  if (numbers.has(field.type)) return asNumber(value);
  if (field.type === 'time') return readTime(value);
  if (words.has(field.type)) return typeof value === 'object' ? undefined : String(value);
  if (field.type === 'flag') return value === true || value === 'true' || value === 'on' || value === 1;
  return value;
}

const entriesOf = (list: unknown): [key: string | number, value: unknown][] => {
  if (Array.isArray(list)) return list.map((value, index) => [index, value]);
  return list !== null && typeof list === 'object' ? Object.entries(list) : [];
};

function draftsOf(kind: Kind, { from, where = [], ...fields }: ItemSpec, scope: Scope): Record<string, unknown>[] {
  const rows = from === undefined ? [[0, scope['']] as const] : entriesOf(compile(from)(scope));
  const tests = (Array.isArray(where) ? where : [where]).map(compile);
  const drafts: Record<string, unknown>[] = [];
  for (const [index, [key, value]] of rows.entries()) {
    const own: Scope = { ...scope, '': value, key, index };
    if (!tests.every((test) => test(own))) continue;
    const draft = Object.fromEntries(
      Object.entries(fields).map(([name, text]) => [
        name,
        fit(fill(text, own), kind.fields[name] as FieldInfo | undefined),
      ]),
    );
    drafts.push({
      ...draft,
      id: String(draft.id ?? ''),
      ...(draft.name === undefined ? {} : { name: String(draft.name) }),
    });
  }
  return drafts;
}

const scopeOf = (lab: Lab, more: Scope = {}): Scope => ({ config: lab.config, settings: lab.settings, ...more });

const collector = (spec: CollectSpec, kinds: Record<string, Kind>) => ({
  every: spec.every as `${number}s`,
  ...(spec.details === undefined ? {} : { details: spec.details }),
  gives: Object.keys(spec.items),
  run: async (lab: Lab) => {
    const answer = await request(lab, spec, scopeOf(lab));
    const scope = scopeOf(lab, { '': answer, answer });
    return Object.fromEntries(Object.entries(spec.items).map(([id, item]) => [id, draftsOf(kinds[id]!, item, scope)]));
  },
});

const without = (spec: object) => Object.fromEntries(Object.entries(spec).filter(([key]) => !requestParts.has(key)));

const connection = ({ test, ...rest }: NonNullable<FileSpec['connect']>) => ({
  ...rest,
  test: async (lab: Lab) => {
    const { name, version, about, same, ...spec } = test;
    const answer = await request(lab, spec, scopeOf(lab));
    return fill({ name, version, about, same }, scopeOf(lab, { '': answer, answer })) as { version?: string };
  },
});

const mapValues = <T, R>(record: Record<string, T> | undefined, make: (value: T) => R) =>
  Object.fromEntries(Object.entries(record ?? {}).map(([key, value]) => [key, make(value)]));

export function fromFile({ kinds = {}, connect, collect, actions, ...rest }: FileSpec): Plugin {
  const own = Object.fromEntries(Object.entries(kinds).map(([id, kind]) => [id, { ...kind, id } as unknown as Kind]));
  const used = new Set(Object.values(collect).flatMap(({ items }) => Object.keys(items)));
  const provides = Object.fromEntries(
    [...used].map((id) => [id, own[id] ?? (standardKinds as Record<string, Kind>)[id]!]),
  );
  return {
    ...rest,
    provides,
    ...(connect ? { connect: connection(connect) } : {}),
    collect: mapValues(collect, (spec) => collector(spec, provides)),
    actions: mapValues(actions, (spec) => ({
      ...without(spec),
      run: async (lab: Lab, { item, input }: { item?: unknown; input?: unknown }) => {
        await request(lab, spec, scopeOf(lab, { '': item, item, input }));
      },
    })),
  } as Plugin;
}
