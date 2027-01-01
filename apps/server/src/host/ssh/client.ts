import { createHash } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { Client, ConnectConfig } from 'ssh2';
import { asFault, stopReason } from '../faults.ts';
import { showPlace } from '../net/addresses.ts';
import type { Dial } from '../net/dial.ts';
import type { Trust } from '../types.ts';
import type { Login, Stop } from './login.ts';

const READY_MS = 20_000;
const algorithms = {
  kex: { append: ['diffie-hellman-group14-sha1', 'diffie-hellman-group-exchange-sha1'], prepend: [], remove: [] },
  cipher: { append: ['aes256-cbc', 'aes128-cbc'], prepend: [], remove: [] },
} as unknown as ConnectConfig['algorithms'];

const keyType = (key: Buffer) => key.subarray(4, 4 + key.readUInt32BE(0)).toString();

function explain(error: unknown, where: string): HostError {
  if (error instanceof HostError) return error;
  const { level, message = '' } = error as { level?: string; message?: string };
  if (level === 'client-authentication') return new HostError('login', `${where}: the user, password or key is wrong`);
  if (/passphrase|integrity check/i.test(message))
    return new HostError('login', `${where}: the key needs the right passphrase`);
  if (/parse privateKey/i.test(message)) return new HostError('login', `${where}: this is not a private key`);
  if (level === 'client-timeout') return new HostError('timeout', `${where}: no answer in time`);
  if (level === 'handshake' || level === 'protocol')
    return new HostError('connect', `${where}: the SSH connection failed (${message})`);
  return asFault(error, where);
}

async function connect(
  stop: Stop,
  login: Login,
  socket: Duplex,
  trust: Trust,
  link: string,
  signal: AbortSignal,
): Promise<Client> {
  const { Client } = await import('ssh2');
  const client = new Client();
  const where = showPlace(stop.host, stop.port);
  let doubt: HostError | undefined;
  const verify = (key: Buffer) => {
    const fingerprint = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
    const known = trust.known(link, where);
    if (known === undefined) trust.remember(link, where, { kind: 'ssh', fingerprint, subject: keyType(key) });
    else if (known !== fingerprint) {
      doubt = new HostError('changed', `${where} shows another key than before`, {
        place: where,
        before: known,
        now: fingerprint,
      });
    }
    return doubt === undefined;
  };
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      signal.removeEventListener('abort', stopped);
      client.off('ready', finish).off('error', failed).off('close', closed);
      client.on('error', () => {});
      if (error === undefined) return resolve(client);
      client.destroy();
      socket.destroy();
      reject(doubt ?? explain(error, where));
    };
    const failed = (error: Error) => finish(error);
    const closed = () => finish(new HostError('connect', `${where}: the connection was closed`));
    const stopped = () => finish(stopReason(signal));
    signal.addEventListener('abort', stopped, { once: true });
    client
      .on('ready', () => finish())
      .on('error', failed)
      .on('close', closed);
    client.on('keyboard-interactive', (_name, _about, _language, prompts, answer) =>
      answer(prompts.map(() => login.password ?? '')),
    );
    try {
      client.connect({
        sock: socket as never,
        username: stop.user,
        ...(login.password ? { password: login.password, tryKeyboard: true } : {}),
        ...(login.key ? { privateKey: login.key } : {}),
        ...(login.passphrase ? { passphrase: login.passphrase } : {}),
        algorithms,
        hostVerifier: verify,
        readyTimeout: READY_MS,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 3,
      });
    } catch (error) {
      finish(error);
    }
  });
}

const through = (client: Client, to: Stop) =>
  new Promise<Duplex>((resolve, reject) => {
    client.forwardOut('127.0.0.1', 0, to.host, to.port, (error, stream) => {
      if (error)
        reject(new HostError('connect', `${showPlace(to.host, to.port)} cannot be reached through the jump host`));
      else resolve(stream);
    });
  });

export async function openClient(
  login: Login,
  trust: Trust,
  link: string,
  dial: Dial,
  signal: AbortSignal,
): Promise<Client> {
  const stops: Stop[] = [...login.jumps, login];
  const clients: Client[] = [];
  const closeAll = () => {
    for (const client of clients.reverse()) client.end();
  };
  try {
    for (const stop of stops) {
      const before = clients.at(-1);
      const socket = before
        ? await through(before, stop)
        : await dial({ host: stop.host, port: stop.port, anywhere: true, typed: true }, signal);
      clients.push(await connect(stop, login, socket, trust, link, signal));
    }
  } catch (error) {
    closeAll();
    throw error;
  }
  const last = clients.pop()!;
  last.on('close', closeAll);
  return last;
}
