import { deepEqual, equal, ok } from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { type AddressInfo, createServer } from 'node:net';
import type { Value } from '@labstead/sandbox';
import { Server as SshServer, utils } from 'ssh2';
import { WebSocketServer } from 'ws';
import { type Callbacks, createHost, type Link } from '../../src/host/index.ts';
import { readKubeconfig } from '../../src/host/kubernetes/kubeconfig.ts';

const connect = (link: Omit<Link, 'id'>) => {
  const host = createHost({ trust: { known: () => undefined, remember: () => {} } });
  const { signal } = new AbortController();
  const context = {
    link: { id: 'check', ...link },
    fields: link.fields,
    secrets: [],
    reach: [],
    callbacks: {} as Callbacks,
  };
  return {
    call: (name: string, args: unknown[]) => host.call({ box: 'check', name, args: args as Value[], signal }, context),
    close: () => host.close(),
  };
};

const yaml = async () => {
  const { call, close } = connect({ via: 'none', fields: {} });
  const text = 'a: 1 # kept\nb: 2\n';
  deepEqual(await call('yaml.parse', [text, {}]), { a: 1, b: 2 });
  equal(await call('yaml.edit', [text, [{ path: ['a'], value: 5 }]]), 'a: 5 # kept\nb: 2\n');
  equal(await call('yaml.write', [{ a: [1] }]), 'a:\n  - 1\n');
  close();
};

const kubeconfig = async () => {
  const cluster = { name: 'one', cluster: { server: 'https://192.0.2.1:6443' } };
  const user = { name: 'alex', user: { token: 'made-up-token' } };
  const context = { name: 'here', context: { cluster: 'one', user: 'alex' } };
  const text = JSON.stringify({ 'current-context': 'here', clusters: [cluster], users: [user], contexts: [context] });
  ok(await readKubeconfig(text));
};

const ssh = async () => {
  const { private: key } = utils.generateKeyPairSync('ed25519');
  const server = new SshServer({ hostKeys: [key] }, (client) => {
    client.on('error', () => {});
    client.on('authentication', (login) => {
      if (login.method === 'password' && login.password === 'made-up-password') login.accept();
      else login.reject(['password']);
    });
    client.on('session', (accept) => {
      accept().on('exec', (take) => {
        const channel = take();
        channel.write('hello\n');
        channel.exit(0);
        channel.end();
      });
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const fields = { user: 'alex', password: 'made-up-password' };
  const { call, close } = connect({ via: 'ssh', address: `127.0.0.1:${port}`, fields });
  const answer = (await call('ssh.run', ['echo hello', {}])) as { code: number; out: string };
  deepEqual([answer.code, answer.out.trim()], [0, 'hello']);
  close();
  server.close();
};

const mqtt = async () => {
  const topics: string[] = [];
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (data: Buffer) => {
      const type = data[0]! >> 4;
      if (type === 1) socket.write(Buffer.from([0x20, 2, 0, 0]));
      if (type !== 3) return;
      const size = data.readUInt16BE(2);
      topics.push(data.toString('utf8', 4, 4 + size));
      socket.write(Buffer.from([0x40, 2, data[4 + size]!, data[5 + size]!]));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const { call, close } = connect({ via: 'mqtt', address: `127.0.0.1:${port}`, fields: {} });
  await call('mqtt.publish', ['made/up', 'on', {}]);
  deepEqual(topics, ['made/up']);
  close();
  server.close();
};

const answerSnmp = (question: Buffer, text: string) => {
  const answer = Buffer.concat([question.subarray(0, -2), Buffer.from([4, text.length]), Buffer.from(text)]);
  const request = 7 + question[6]!;
  const list = request + 2 + (2 + question[request + 3]!) + 3 + 3;
  answer[request] = 0xa2;
  for (const size of [1, request + 1, list + 1, list + 3]) answer[size] = answer[size]! + text.length;
  return answer;
};
const snmp = async () => {
  const agent = createSocket('udp4');
  agent.on('message', (question, from) => agent.send(answerSnmp(question, 'rack'), from.port, from.address));
  await new Promise<void>((done) => agent.bind(0, '127.0.0.1', done));
  const { call, close } = connect({ via: 'snmp', address: `127.0.0.1:${agent.address().port}`, fields: {} });
  const oid = '1.3.6.1.2.1.1.5.0';
  deepEqual(await call('snmp.get', [[oid]]), { [oid]: 'rack' });
  close();
  agent.close();
};

const socket = async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  server.on('connection', (one) => one.send('hello'));
  await new Promise<void>((done) => server.once('listening', () => done()));
  const { port } = server.address() as AddressInfo;
  const { call, close } = connect({ via: 'http', address: `http://127.0.0.1:${port}`, fields: {} });
  const idle = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };
  const stream = (await call('http.socket', ['/', {}, idle])) as unknown as AsyncIterable<unknown>;
  for await (const message of stream) {
    equal(String(message), 'hello');
    break;
  }
  close();
  server.close();
};

export const wires = { yaml, kubeconfig, ssh, mqtt, 'net-snmp': snmp, ws: socket };
