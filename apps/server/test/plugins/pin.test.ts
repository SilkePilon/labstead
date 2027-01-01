import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Plugin } from '@labstead/sdk';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createSignIns } from '../../src/plugins/signin.ts';

let asked: { method?: string; url?: string; client?: string }[];
let answers: unknown[];
let address: string;
let close: () => void;
beforeEach(async () => {
  asked = [];
  answers = [];
  const server = createServer(({ method, url, headers }, reply) => {
    asked.push({ method, url, client: String(headers['x-client']) });
    reply.end(JSON.stringify(answers.shift()));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterEach(() => close());

const plugin = {
  id: 'player',
  name: 'Player',
  connect: {
    fields: { token: { type: 'secret', optional: true } },
    signIn: {
      pin: '{address}/pins',
      check: '{address}/pins/{id}',
      link: 'https://example.com/link?pin={code}',
      token: 'authToken',
      headers: { 'X-Client': '{client}' },
    },
  },
} as unknown as Plugin;

it('signs in with a pin, and keeps the same client while it waits', async () => {
  let time = 1_000_000;
  const signIns = createSignIns(() => time);
  answers = [
    { id: 7, code: 'AB12', expiresIn: 600 },
    { id: 7, authToken: null },
    { id: 7, authToken: 'right' },
  ];
  const begun = await signIns.begin(plugin, { address });
  expect(begun).toMatchObject({ code: 'AB12', link: 'https://example.com/link?pin=AB12', until: time + 600_000 });
  expect(await signIns.check(begun.poll)).toBe('waiting');
  time += 3000;
  expect(await signIns.check(begun.poll)).toBe('waiting');
  time += 3000;
  expect(await signIns.check(begun.poll)).toEqual({ access: 'right', more: {}, plugin: 'player', fields: { address } });
  expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual(['POST /pins', 'GET /pins/7', 'GET /pins/7']);
  expect(asked[0]!.client).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Set(asked.map(({ client }) => client)).size).toBe(1);
});

it('ends when the pin is gone, and refuses an answer without a code', async () => {
  let time = 1_000_000;
  const signIns = createSignIns(() => time);
  answers = [{ id: 7, code: 'AB12' }, { errors: [{ code: 1020, message: 'Code not found or expired' }] }, {}];
  const { poll } = await signIns.begin(plugin, { address });
  time += 3000;
  expect(await signIns.check(poll)).toBe('refused');
  await expect(signIns.begin(plugin, { address })).rejects.toThrow('does not give a code');
});
