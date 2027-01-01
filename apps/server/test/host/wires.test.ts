import { execFileSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { TLSSocket } from 'node:tls';
import { markSecret } from '@labstead/sdk/runtime';
import { describe, expect, test } from 'vitest';
import { later, serveTcp, Typing, take, text, useHost } from './setup.ts';

describe('tcp', () => {
  test('sends, half closes, reads the rest and puts in secrets', async () => {
    const { port } = await serveTcp((socket) => {
      let got = '';
      socket.on('data', (chunk) => {
        got += chunk;
      });
      socket.on('end', () => socket.end(`got ${got}`));
    });
    const fields = { server: `127.0.0.1:${port}`, key: 'very-secret-key' };
    const { call } = useHost({ link: { via: 'none', fields }, fields, secrets: ['key'], reach: ['{server}'] });
    const typing = new Typing();
    const output = await call('tcp', [`127.0.0.1:${port}`, {}, typing]);
    typing.type('login ', markSecret('key'));
    typing.end();
    expect(text(await take(output))).toBe(`got login ${markSecret('key')}`);
    await expect(call('tcp', ['127.0.0.1:1', {}, new Typing()])).rejects.toMatchObject({ code: 'blocked' });
  });

  test('switches to TLS halfway and fills in secrets inside base64', async () => {
    const pem = execFileSync(
      'openssl',
      [...'req -x509 -newkey rsa:2048 -nodes -days 3 -subj /CN=mail -keyout - -out -'.split(' ')],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const { port } = await serveTcp((socket) => {
      socket.once('data', (first) => {
        socket.write(`plain ${first}\n`);
        const safe = new TLSSocket(socket, { isServer: true, key: pem, cert: pem });
        safe.on('data', (chunk) => safe.write(`safe ${chunk}`));
      });
    });
    const fields = { server: `127.0.0.1:${port}`, key: 'very-secret-key' };
    const { call } = useHost({ link: { via: 'none', fields }, fields, secrets: ['key'], reach: ['{server}'] });
    const typing = new Typing();
    const output = (await call('tcp', [fields.server, {}, typing])) as unknown as AsyncIterator<Uint8Array>;
    const next = async () => Buffer.from((await output.next()).value).toString();
    typing.type('hello');
    expect(await next()).toBe('plain hello\n');
    for (const user of ['a', 'al', 'alex']) {
      if (user === 'a') typing.type({ secure: true });
      typing.type(`AUTH ${Buffer.from(`\0${user}\0${markSecret('key')}`).toString('base64')}\n`);
      expect(await next()).toBe(`safe AUTH ${Buffer.from(`\0${user}\0very-secret-key`).toString('base64')}\n`);
    }
    await output.return!();
  });

  test('refuses data that was sent before the encryption', async () => {
    const { port } = await serveTcp((socket) => {
      socket.once('data', () => socket.write('go ahead\ninjected\n'));
    });
    const { call } = useHost({ link: { via: 'none', address: `127.0.0.1:${port}` } });
    const typing = new Typing();
    const output = await call('tcp', [`127.0.0.1:${port}`, {}, typing]);
    typing.type('hello');
    await new Promise((go) => setTimeout(go, 100));
    typing.type({ secure: true });
    await new Promise((go) => setTimeout(go, 20));
    await expect(take(output)).rejects.toMatchObject({ code: 'answer' });
  });

  test('the host of the connection is refused when nobody listens', async () => {
    const { call } = useHost({ link: { via: 'none', address: '127.0.0.1' } });
    await expect(call('tcp', ['127.0.0.1:1', {}, new Typing()])).rejects.toMatchObject({ code: 'refused' });
  });

  test('a box cannot open more than its share', async () => {
    const { port } = await serveTcp(() => {});
    const { call } = useHost({ link: { via: 'none', address: `127.0.0.1:${port}` } });
    const open = () => call('tcp', [`127.0.0.1:${port}`, {}, new Typing()]);
    const streams = (await Promise.all(Array.from({ length: 48 }, open))) as unknown as AsyncIterator<Uint8Array>[];
    await expect(open()).rejects.toMatchObject({ code: 'limit' });
    await streams[0]!.return!();
    await open();
  });
});

describe('udp', () => {
  async function echo(answers: number) {
    const socket = createSocket('udp4');
    const got: string[] = [];
    socket.on('message', (message, from) => {
      got.push(message.toString());
      for (let index = 0; index < answers; index++) socket.send(`${index} ${message}`, from.port, from.address);
    });
    await new Promise<void>((ready) => socket.bind(0, '0.0.0.0', ready));
    later(() => new Promise<void>((done) => socket.close(done)));
    return { port: socket.address().port, got };
  }

  test('collects replies, or what came in time', async () => {
    const { port } = await echo(2);
    const { call } = useHost({ link: { via: 'none', address: `127.0.0.1:${port}` } });
    const list = (given: unknown) => (given as Uint8Array[]).map((reply) => Buffer.from(reply).toString());
    expect(list(await call('udp', [`127.0.0.1:${port}`, 'hi', { replies: 2 }]))).toEqual(['0 hi', '1 hi']);
    expect(list(await call('udp', [`127.0.0.1:${port}`, 'hi', { replies: 5, timeout: '100ms' }]))).toHaveLength(2);
  });

  test('sends to everyone only with the right for it', async () => {
    const { port, got } = await echo(0);
    const ask = ['127.255.255.255', port].join(':');
    await expect(useHost({ link: { via: 'none' } }).call('udp', [ask, 'wake', { replies: 0 }])).rejects.toMatchObject({
      code: 'blocked',
    });
    const { call } = useHost({ link: { via: 'none' }, reach: [`local:${port}`] });
    expect(await call('udp', [ask, 'wake', { replies: 0 }])).toEqual([]);
    await new Promise((go) => setTimeout(go, 50));
    expect(got).toEqual(['wake']);
  });
});
