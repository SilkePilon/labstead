import { standardKinds } from '@labstead/sdk';
import { isMap, isNode, LineCounter, parseDocument } from 'yaml';
import { z } from 'zod';
import { KitError } from '../error.ts';
import { checkExpressions } from './expression.ts';
import type { FileSpec } from './spec.ts';

const text = z.string();
const anything = z.record(z.string(), z.unknown());
const requestParts = {
  get: z.union([text, z.record(z.string(), text)]).optional(),
  post: text.optional(),
  put: text.optional(),
  patch: text.optional(),
  delete: text.optional(),
  query: anything.optional(),
  headers: z.record(z.string(), text).optional(),
  json: z.unknown().optional(),
  form: anything.optional(),
};
const oneRequest = (value: object) =>
  ['get', 'post', 'put', 'patch', 'delete'].filter((name) => (value as Record<string, unknown>)[name] !== undefined)
    .length === 1;
const oneRequestText = 'needs one of get, post, put, patch or delete';

const collect = z
  .strictObject({
    ...requestParts,
    every: text,
    details: z.boolean().optional(),
    items: z.record(
      z.string(),
      z.looseObject({
        id: z.union([text, z.number()]),
        from: text.optional(),
        where: z.union([text, z.array(text)]).optional(),
      }),
    ),
  })
  .refine(oneRequest, oneRequestText);
const action = z
  .strictObject({
    ...requestParts,
    name: text.optional(),
    what: text.optional(),
    icon: text.optional(),
    on: z.union([text, z.array(text)]).optional(),
    permission: text.optional(),
    rule: z.enum(['allow', 'ask', 'block']).optional(),
    when: z.record(z.string(), z.array(z.unknown())).optional(),
    input: anything.optional(),
    confirm: text.optional(),
    busy: text.optional(),
    done: text.optional(),
    strong: z.boolean().optional(),
    timeout: text.optional(),
  })
  .refine(oneRequest, oneRequestText);

const evaluated = ['get', 'post', 'put', 'patch', 'delete', 'query', 'headers', 'json', 'form'] as const;

const file = z.strictObject({
  id: text,
  name: text,
  version: text.optional(),
  what: text,
  about: text,
  group: text,
  logo: text.optional(),
  icon: text.optional(),
  needs: text.optional(),
  reach: z.array(text).optional(),
  finds: z.union([anything, z.array(anything)]).optional(),
  kinds: z.record(z.string(), z.looseObject({ fields: anything })).optional(),
  connect: z
    .strictObject({
      via: z.literal('http').optional(),
      fields: z.record(z.string(), anything).optional(),
      headers: z.record(z.string(), text).optional(),
      query: z.record(z.string(), text).optional(),
      basic: z.strictObject({ user: text, password: text }).optional(),
      cookies: z.boolean().optional(),
      optional: z.boolean().optional(),
      guide: anything.optional(),
      test: z
        .strictObject({
          ...requestParts,
          name: text.optional(),
          version: text.optional(),
          about: text.optional(),
          same: text.optional(),
        })
        .refine(oneRequest, oneRequestText),
    })
    .optional(),
  settings: z.record(z.string(), anything).optional(),
  collect: z.record(z.string(), collect),
  actions: z.record(z.string(), action).optional(),
  alerts: z.record(z.string(), anything).optional(),
  widgets: z.array(anything).optional(),
  pages: z.array(anything).optional(),
});

function problemsOf(spec: z.infer<typeof file>): [path: (string | number)[], text: string][] {
  const problems: [(string | number)[], string][] = [];
  const check = (path: (string | number)[], value: unknown) =>
    checkExpressions(value, (problem) => problems.push([path, problem]));
  for (const [id, { items, details, ...parts }] of Object.entries(spec.collect)) {
    for (const part of evaluated) check(['collect', id, part], parts[part]);
    for (const [kind, item] of Object.entries(items)) {
      if (!(kind in (spec.kinds ?? {})) && !Object.hasOwn(standardKinds, kind)) {
        problems.push([['collect', id, 'items', kind], 'is not a shared kind and not in kinds']);
      }
      for (const [field, value] of Object.entries(item)) check(['collect', id, 'items', kind, field], value);
      if (item.name === undefined && !details) problems.push([['collect', id, 'items', kind], 'needs a name']);
    }
  }
  for (const [id, parts] of Object.entries(spec.actions ?? {})) {
    for (const part of evaluated) check(['actions', id, part], parts[part]);
  }
  if (spec.connect)
    for (const part of ['name', 'version', 'about', 'same'] as const)
      check(['connect', 'test', part], spec.connect.test[part]);
  return problems;
}

export function readFile(name: string, source: string): FileSpec {
  const lines = new LineCounter();
  const document = parseDocument(source, { lineCounter: lines, prettyErrors: false });
  const place = (offset: number | undefined) => (offset === undefined ? name : `${name}:${lines.linePos(offset).line}`);
  const [broken] = document.errors;
  if (broken) throw new KitError(`${place(broken.pos[0])} is not valid YAML. ${broken.message}`);
  const at = (path: readonly PropertyKey[]) => {
    for (let length = path.length; length > 0; length--) {
      const holder = document.getIn(path.slice(0, length - 1) as string[], true);
      const key = path[length - 1];
      const pair = isMap(holder) ? holder.items.find((entry) => String(entry.key) === String(key)) : undefined;
      if (isNode(pair?.key) && pair.key.range) return place(pair.key.range[0]);
    }
    return name;
  };
  const parsed = file.safeParse(document.toJS({ maxAliasCount: 50 }));
  const problems: [readonly PropertyKey[], string][] = parsed.success
    ? problemsOf(parsed.data)
    : parsed.error.issues.map(({ path, message }) => [path, message]);
  if (problems.length > 0) {
    throw new KitError(problems.map(([path, problem]) => `${at(path)} ${path.join('.')} ${problem}`).join('\n'));
  }
  return parsed.data as unknown as FileSpec;
}
