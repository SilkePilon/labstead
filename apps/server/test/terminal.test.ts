import { beforeEach, describe, expect, it } from 'vitest';
import type { Core, Who } from '../src/core.ts';
import { Problem } from '../src/problem.ts';
import { createTerminal } from '../src/terminal/index.ts';

type Open = (who: Who, query: URLSearchParams) => Promise<unknown>;
const who = { me: { id: 'alex', name: 'Alex' } } as Who;
const items: Record<string, { id: string; name: string; app?: string; state?: string }[]> = {
  app: [{ id: 'files', name: 'Files' }],
  part: [
    { id: 'files-db', name: 'Database', app: 'files', state: 'stopped' },
    { id: 'files-web', name: 'Web', app: 'files', state: 'running' },
  ],
  machine: [{ id: 'mini', name: 'mini' }],
};

describe('opening a terminal', () => {
  let open: Open;
  let able: string[];
  let sees: boolean;
  const calls: unknown[][] = [];
  const log: string[] = [];
  beforeEach(() => {
    able = ['machine/mini', 'part/files-db', 'part/files-web'];
    sees = true;
    calls.length = log.length = 0;
    createTerminal({
      api: { terminal: (run: Open) => (open = run) },
      items: {
        one: (kind: string, id: string) => items[kind]?.find((one) => one.id === id),
        all: (kind: string) => items[kind],
        view: () => undefined,
      },
      access: {
        sees: () => sees,
        check: (_me: unknown, permission: string, app?: string) => {
          if (app === 'closed') throw new Problem(403, 'blocked', permission);
        },
      },
      plugins: {
        able: (kind: string, id: string) => able.includes(`${kind}/${id}`) && { connection: 'docker-1' },
        shell: async (...args: unknown[]) => calls.push(args),
      },
      audit: { add: ({ what }: { what: string }) => log.push(what) },
    } as unknown as Core);
  });
  const ask = (text: string) => open(who, new URLSearchParams(text));

  it('asks the plugin of a machine and writes it down', async () => {
    await ask('kind=machine&id=mini&cols=120&rows=40');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.slice(0, 3)).toMatchObject(['docker-1', ['terminal', 'open'], { cols: 120, rows: 40 }]);
    expect(log).toEqual(['Opened a terminal in mini']);
  });
  it('takes the running part when the plugin has no terminal for the whole app', async () => {
    await ask('kind=app&id=files&cols=-5&rows=none');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.slice(0, 3)).toMatchObject([
      'docker-1',
      ['terminal', 'open'],
      { item: { id: 'files-web' }, cols: 1, rows: 24 },
    ]);
  });
  it('refuses what is hidden, gone or has no terminal', async () => {
    await expect(ask('kind=app&id=nothing')).rejects.toMatchObject({ status: 404 });
    sees = false;
    await expect(ask('kind=machine&id=mini')).rejects.toMatchObject({ status: 404 });
    sees = true;
    able = [];
    await expect(ask('kind=app&id=files')).rejects.toMatchObject({ status: 409 });
    expect(log).toEqual([]);
  });
});
