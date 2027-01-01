import { randomUUID } from 'node:crypto';
import type { Value } from '@labstead/sandbox';
import { HostError } from '@labstead/sdk/runtime';
import type { MqttClient } from 'mqtt';
import { asFault, stopReason } from './faults.ts';
import { readAddress, showPlace } from './net/addresses.ts';
import { openTls } from './net/dial.ts';
import { LateSocket } from './net/late.ts';
import { Mailbox } from './streams/mailbox.ts';
import type { Work } from './work.ts';

interface Message {
  topic: string;
  text: string;
  retained: boolean;
}
type Version = 4 | 5;

const OPEN_MS = 15_000;
const secureSchemes = ['mqtts', 'ssl', 'tls'];
const badVersion = [1, 132];
const badLogin = [4, 5, 134, 135];

function readBroker(work: Work) {
  const { address, fields, anyCertificate, id, typed } = work.context.link;
  const read = readAddress(address ?? '', 'any');
  if (!read?.host) throw new HostError('input', 'The address of the broker is not complete');
  if (/^wss?$/.test(read.scheme))
    throw new HostError('input', 'Use the normal port of the broker, not the one for websockets');
  const secure = secureSchemes.includes(read.scheme) || read.port === 8883;
  const place = { host: read.host, port: read.port ?? (secure ? 8883 : 1883), anywhere: true, typed };
  const secured = { trust: work.state.trust, link: id, anyCertificate, ca: fields.ca || undefined };
  const open = () =>
    new LateSocket(async (signal) => {
      const plain = await work.state.dial(place, signal);
      return secure ? openTls(plain, place, secured, signal) : plain;
    });
  return {
    where: showPlace(place.host, place.port),
    open,
    user: fields.user || read.user,
    password: fields.password || read.password,
  };
}

function explain(error: unknown, where: string): HostError {
  const { code } = error as { code?: unknown };
  if (badLogin.includes(code as number)) return new HostError('login', `${where}: the user or password is wrong`);
  return asFault(error, where);
}

async function openVersion(work: Work, protocolVersion: Version, again: boolean): Promise<MqttClient> {
  const { MqttClient } = await import('mqtt');
  const { where, open, user, password } = readBroker(work);
  const client = new MqttClient(open, {
    protocolVersion,
    clientId: `labstead-${randomUUID().slice(0, 12)}`,
    ...(user ? { username: user, password } : {}),
    clean: true,
    keepalive: 30,
    connectTimeout: OPEN_MS,
    reconnectPeriod: again ? 2000 : 0,
  });
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      work.signal.removeEventListener('abort', stop);
      client.off('connect', ready).off('error', finish).off('close', closed);
      client.on('error', () => {});
      if (error === undefined) return resolve(client);
      client.end(true);
      reject(badVersion.includes((error as { code?: number }).code ?? 0) ? error : explain(error, where));
    };
    const ready = () => finish();
    const closed = () => finish(new HostError('connect', `${where}: the connection was closed`));
    const stop = () => finish(stopReason(work.signal));
    const timer = setTimeout(() => finish(new HostError('timeout', `${where}: no answer in time`)), OPEN_MS);
    client.on('connect', ready).on('error', finish).on('close', closed);
    work.signal.addEventListener('abort', stop, { once: true });
  });
}

async function openClient(work: Work, again: boolean): Promise<MqttClient> {
  const wanted = work.context.link.fields.version;
  if (wanted) return openVersion(work, wanted.startsWith('5') ? 5 : 4, again);
  try {
    return await openVersion(work, 4, again);
  } catch (error) {
    if (error instanceof HostError) throw error;
    return openVersion(work, 5, again);
  }
}

export async function subscribe(work: Work, topics: string[]): Promise<Value> {
  const release = work.allowance.hold('stream');
  try {
    const client = await openClient(work, true);
    const { where } = readBroker(work);
    const box = new Mailbox<Message>({
      signal: work.allowance.signal,
      close: () => {
        release();
        client.end(true);
      },
    });
    client.on('message', (topic, payload, { retain }) => {
      work.allowance.spend(payload.length)?.catch(() => {});
      box.put({ topic, text: work.redactor.text(payload.toString()), retained: retain });
    });
    client.on('error', (error) => {
      const fault = explain(error, where);
      if (['login', 'changed', 'certificate'].includes(fault.code)) box.end(fault);
    });
    try {
      const granted = await client.subscribeAsync(topics, { qos: 1 });
      const refused = granted.find(({ qos }) => qos >= 128);
      if (refused) throw new HostError('denied', `${where}: ${refused.topic} may not be read`);
    } catch (error) {
      void box.return();
      throw error instanceof HostError ? error : new HostError('denied', `${where}: the topics may not be read`);
    }
    return box;
  } catch (error) {
    release();
    throw error;
  }
}

export async function publish(
  work: Work,
  topic: string,
  message: unknown,
  { retain = false }: { retain?: boolean },
): Promise<Value> {
  const client = await openClient(work, false);
  const payload =
    typeof message === 'string'
      ? work.vault.fillMessage(message)
      : (JSON.stringify(work.vault.fillJson(message)) ?? '');
  try {
    await client.publishAsync(topic, payload, { qos: 1, retain });
  } catch (error) {
    throw new HostError('denied', `${readBroker(work).where}: the message was refused (${(error as Error).message})`);
  } finally {
    client.end();
  }
  return null;
}
