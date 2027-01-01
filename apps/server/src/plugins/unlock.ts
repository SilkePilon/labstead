import { Script } from 'node:vm';
import type { Ability, Finds, Inside, Item, Json, Unlock } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { Problem } from '../problem.ts';
import type { CallbackMaker } from './callbacks.ts';

const LARGEST = 2 ** 20;
const PATTERN_MS = 100;
const MAKING = '60s';
const names = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function findPattern(text: string, pattern: string): string | undefined {
  const script = new Script(
    'const found = new RegExp(pattern, "m").exec(text); found ? (found[1] ?? found[0]) : undefined',
  );
  try {
    const found: unknown = script.runInNewContext({ pattern, text }, { timeout: PATTERN_MS });
    return typeof found === 'string' ? found : undefined;
  } catch {
    return undefined;
  }
}

export const createUnlock = (core: Core, { run, files }: Pick<CallbackMaker, 'run' | 'files'>) => {
  const targets = (app: Item): Item[] => {
    const parts = core.items.all('part').filter((part) => part.app === app.id);
    const running = parts.filter((part) => (part as unknown as { state: string }).state === 'running');
    return [...running, app];
  };
  const can = (item: Item, ability: Ability) => core.plugins.able(item.kind, item.id, ability) !== undefined;

  async function inside(item: Item, name: string, actor: Actor): Promise<string | undefined> {
    const source = core.plugins.able(item.kind, item.id, 'inspect');
    if (!source) return undefined;
    const args = { item } as unknown as Json;
    const seen = await core.plugins
      .call<Partial<Inside> | null>(source.connection, ['inspect', 'read'], args, actor)
      .catch(() => null);
    const variables = seen?.variables ?? {};
    const value: unknown = Object.hasOwn(variables, name) ? variables[name] : undefined;
    return typeof value === 'string' && value !== '' ? value : undefined;
  }
  async function env(item: Item, name: string, actor: Actor): Promise<string | undefined> {
    const known = await inside(item, name, actor);
    if (known !== undefined) return known;
    if (!names.test(name) || !can(item, 'run')) return undefined;
    const { code, out } = await run(item, `printenv ${name}`, { timeout: '10s' }, actor);
    return code === 0 ? out.replace(/\r?\n$/, '') : undefined;
  }
  async function file(item: Item, path: string, actor: Actor): Promise<string | undefined> {
    if (!can(item, 'files') && !can(item, 'run')) return undefined;
    const bytes = await files.read(item, path, actor);
    return bytes.byteLength > LARGEST ? undefined : Buffer.from(bytes).toString('utf8');
  }
  async function made(item: Item, command: string, actor: Actor): Promise<string | undefined> {
    if (!can(item, 'run')) return undefined;
    const { code, out } = await run(item, command, { timeout: MAKING }, actor);
    return code === 0 ? out : undefined;
  }
  async function read(rule: Unlock, items: Item[], actor: Actor): Promise<string | undefined> {
    if (rule.value !== undefined) return rule.value;
    for (const item of items) {
      const text = await (rule.env
        ? env(item, rule.env, actor)
        : rule.file
          ? file(item, rule.file, actor)
          : rule.run
            ? made(item, rule.run, actor)
            : undefined
      )?.catch(() => undefined);
      const found = text === undefined ? undefined : rule.pattern ? findPattern(text, rule.pattern) : text.trim();
      if (found) return found;
    }
    return undefined;
  }

  return async (finds: Finds[], app: Item, actor: Actor): Promise<Record<string, string>> => {
    const rules = finds.flatMap(({ unlock }) => unlock ?? []);
    if (rules.length === 0) throw new Problem(422, 'input', 'The key of this app cannot be read');
    const items = targets(app);
    const found: Record<string, string> = {};
    for (const rule of rules) {
      if (found[rule.field] !== undefined) continue;
      const value = await read(rule, items, actor);
      if (value) found[rule.field] = value;
    }
    return found;
  };
};
export type ReadKeys = ReturnType<typeof createUnlock>;
