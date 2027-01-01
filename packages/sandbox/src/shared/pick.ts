export type PickPath = string | string[];

interface Branch {
  whole: boolean;
  children: Map<string, Branch>;
}

const UNSAFE = '__proto__';

const branch = (): Branch => ({ whole: false, children: new Map() });

function plan(paths: PickPath[]): Branch {
  const root = branch();
  for (const path of paths) {
    let at = root;
    for (const key of typeof path === 'string' ? path.split('.') : path) {
      let next = at.children.get(key);
      if (!next) at.children.set(key, (next = branch()));
      at = next;
    }
    at.whole = true;
  }
  return root;
}

function prune(value: unknown, at: Branch): unknown {
  if (at.whole || value === null || typeof value !== 'object') return value;
  const every = at.children.get('*');
  if (Array.isArray(value)) return every ? value.map((item) => prune(item, every)) : [];
  const kept: Record<string, unknown> = {};
  const source = value as Record<string, unknown>;
  if (every) for (const key of Object.keys(source)) if (key !== UNSAFE) kept[key] = prune(source[key], every);
  for (const [key, next] of at.children) {
    if (key !== '*' && key !== UNSAFE && Object.hasOwn(source, key)) kept[key] = prune(source[key], next);
  }
  return kept;
}

export function pickJson(text: string, paths: PickPath[]): string {
  return JSON.stringify(prune(JSON.parse(text), plan(paths)));
}
