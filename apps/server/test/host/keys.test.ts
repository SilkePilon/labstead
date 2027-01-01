import { readdirSync } from 'node:fs';
import type { Plugin } from '@labstead/sdk';
import { describe, expect, test } from 'vitest';
import { Exchange } from '../../src/host/http/exchange.ts';
import { Allowance } from '../../src/host/limits.ts';
import { LinkState } from '../../src/host/link-state.ts';
import type { HostContext, Link } from '../../src/host/types.ts';
import { Work } from '../../src/host/work.ts';
import { later, MemoryTrust, noCallbacks, serve, useHost } from './setup.ts';

const folder = new URL('../../../../plugins/', import.meta.url);
const ids = readdirSync(folder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !/^(_|node_modules)/.test(entry.name))
  .map(({ name }) => name);
const all = (
  await Promise.all(
    ids.map((id) =>
      import(`${folder.href}${id}/plugin.ts`).then(
        (one) => one.default as Plugin,
        () => undefined,
      ),
    ),
  )
).filter((plugin) => plugin !== undefined);

const exact = (reach: string[] = []) => reach.filter((host) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host));
const alone = all.flatMap((plugin) => {
  const { connect, reach } = plugin;
  const fields = Object.entries(connect?.fields ?? {});
  const secrets = fields.filter(([, { type }]) => type === 'secret').map(([name]) => name);
  const sent = JSON.stringify(connect?.headers ?? {});
  const uses = secrets.filter((name) => sent.includes(`{${name}}`));
  const [host] = exact(reach);
  return host && uses.length && !fields.some(([, { type }]) => type === 'address') ? [{ plugin, host, uses }] : [];
});

describe('a service without an address of its own', () => {
  test('there are such plugins', () => {
    expect(alone.map(({ plugin }) => plugin.id)).toEqual(expect.arrayContaining(['claude', 'openai', 'openrouter']));
  });
  test.each(alone.map((one) => [one.plugin.id, one] as const))(
    '%s sends its key',
    async (_id, { plugin, host, uses }) => {
      const names = Object.keys(plugin.connect!.fields ?? {});
      const fields: Record<string, string> = Object.fromEntries(names.map((name) => [name, `made-up-${name}`]));
      const link: Link = { id: plugin.id, via: 'http', fields, headers: plugin.connect!.headers ?? {} };
      const state = new LinkState(link, new MemoryTrust());
      const context: HostContext = { link, fields, secrets: [], reach: plugin.reach ?? [], callbacks: noCallbacks };
      const work = new Work(state, context, new Allowance(), new AbortController().signal);
      const exchange = new Exchange(work);
      const headers = await exchange.headers(await exchange.find(`https://${host}/`), undefined, undefined);
      for (const name of uses) expect(JSON.stringify(headers)).toContain(`made-up-${name}`);
      const plain = await exchange.headers(
        { ...(await exchange.find(`https://${host}/`)), home: false },
        undefined,
        undefined,
      );
      expect(JSON.stringify(plain)).not.toContain('made-up');
    },
  );
  test('only the named host gets the key, not one from a wider rule', async () => {
    const answer = (request: { headers: Record<string, unknown> }, response: { end(text: string): void }) =>
      response.end(request.headers['x-key'] ? 'with key' : 'no key');
    const named = await serve(answer);
    const other = await serve(answer);
    later(() => undefined);
    const link = { headers: { 'X-Key': '{key}' }, fields: { key: 'a' } };
    const open = useHost({ link, reach: [`127.0.0.1:${named.port}`, 'local'] });
    expect(await open.get(named.address)).toBe('with key');
    expect(await open.get(other.address)).toBe('no key');
  });
});
