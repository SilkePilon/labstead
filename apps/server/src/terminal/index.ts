import type { Json } from '@labstead/sdk';
import type { Core, Module } from '../core.ts';
import { Problem } from '../problem.ts';

const MOST = 1000;
const sizeOf = (query: URLSearchParams, name: string, usual: number) =>
  Math.min(MOST, Math.max(1, Math.floor(Number(query.get(name))) || usual));

const findSource = (core: Core, kind: string, id: string) => {
  const direct = core.plugins.able(kind, id, 'terminal');
  if (direct) return { kind, id, source: direct };
  if (kind !== 'app') return undefined;
  for (const part of core.items.all('part')) {
    const source = part.app === id && part.state === 'running' && core.plugins.able('part', part.id, 'terminal');
    if (source) return { kind: 'part', id: part.id, source };
  }
  return undefined;
};

export const createTerminal = (core: Core): Module => {
  core.api.terminal(async (who, query) => {
    const kind = query.get('kind') ?? 'app';
    const id = query.get('id') ?? '';
    const item = core.items.one(kind, id);
    if (!item || !core.access.sees(who.me, item)) throw new Problem(404, 'missing', 'This item no longer exists');
    core.access.check(who.me, 'shell', kind === 'app' ? id : item.app);
    const found = findSource(core, kind, id);
    if (!found) throw new Problem(409, 'terminal', `No connected plugin can open a terminal in ${item.name}`);
    const { connection } = found.source;
    const target = core.items.view(found.kind, found.id, connection) ?? core.items.one(found.kind, found.id) ?? item;
    const args = { item: target, cols: sizeOf(query, 'cols', 80), rows: sizeOf(query, 'rows', 24) };
    const shell = await core.plugins.shell(connection, ['terminal', 'open'], args as unknown as Json, { me: who.me });
    core.audit.add({
      who: who.me,
      what: `Opened a terminal in ${item.name}`,
      on: { kind, id, name: item.name },
      result: 'done',
    });
    return shell;
  });
  return { name: 'terminal' };
};
