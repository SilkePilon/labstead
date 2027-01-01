import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';
import { down, over, several } from '../../_notify/test/messages.ts';

const { APPRISE_URL: address, APPRISE_HOST: host } = process.env;
const folder = new URL('..', import.meta.url);

it.skipIf(!address || !host)(
  'sends through a real server to a service',
  async () => {
    const got: { title: string; message: string; type: string }[] = [];
    const service = createServer((request, response) => {
      let text = '';
      request.on('data', (chunk) => {
        text += chunk;
      });
      request.on('end', () => {
        got.push(JSON.parse(text));
        response.end('ok');
      });
    });
    await new Promise<void>((ready) => service.listen(0, '0.0.0.0', ready));
    const { port } = service.address() as AddressInfo;
    const name = `home${Date.now()}`;
    const add = await fetch(`${address}/add/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ urls: `json://${host}:${port}` }),
    });
    expect(add.ok).toBe(true);
    await using apprise = await openLive(folder, { address: address!, name });
    expect(await apprise.test()).toEqual({ name: 'Apprise', about: '1 service' });
    for (const message of [down, several, over]) await apprise.send(message);
    expect(got).toMatchObject([
      { title: down.title, type: 'failure' },
      { title: several.title },
      { title: over.title, type: 'success' },
    ]);
    expect(got[0]!.message).toContain(down.text);
    await new Promise((done) => service.close(done));
    await expect(apprise.send(down)).rejects.toThrow('At least one service did not accept the message');
    await using empty = await openLive(folder, { address: address!, name: 'nothing-here' });
    await expect(empty.test()).rejects.toThrow('no services');
  },
  30_000,
);
