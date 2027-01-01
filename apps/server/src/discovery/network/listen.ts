import { createSocket } from 'node:dgram';
import { type Answer, readAnswers, writeQuestion } from './dns.ts';

const LISTEN_MS = 4000;
const NAMES_MS = 1500;
const MOST_NAMES = 24;
export interface Announced {
  service: string;
  host: string;
  port?: number;
  name?: string;
}

function shout(
  port: number,
  group: string,
  messages: Uint8Array[],
  ms: number,
  heard: (data: Uint8Array, from: string) => void,
): Promise<void> {
  return new Promise((resolve) => {
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        return resolve();
      }
      resolve();
    };
    const timer = setTimeout(finish, ms);
    socket.on('error', finish);
    socket.on('message', (data, { address }) => heard(data, address));
    socket.bind(0, () => {
      for (const message of messages) socket.send(message, port, group, () => {});
      setTimeout(() => {
        for (const message of messages) socket.send(message, port, group, () => {});
      }, 1000).unref();
    });
  });
}

export function joinAnswers(answers: Answer[], from: string, wanted: string[]): Announced[] {
  return answers
    .filter(({ type, data, name }) => type === 12 && data.target && wanted.includes(name.replace(/\.local$/, '')))
    .map(({ name, data }) => {
      const place = answers.find((one) => one.type === 33 && one.name === data.target);
      const address = answers.find((one) => one.type === 1 && one.name === place?.data.target)?.data.address;
      const title = data.target!.slice(0, -(name.length + 1));
      return {
        service: name.replace(/\.local$/, ''),
        host: address ?? from,
        ...(place?.data.port ? { port: place.data.port } : {}),
        ...(title ? { name: title } : {}),
      };
    });
}

export async function hearNames(names: string[], ms = NAMES_MS): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const messages = Array.from({ length: Math.ceil(wanted.size / MOST_NAMES) }, (_, index) =>
    writeQuestion([...wanted].slice(index * MOST_NAMES, (index + 1) * MOST_NAMES), 'A'),
  );
  if (messages.length)
    await shout(5353, '224.0.0.251', messages, ms, (data) => {
      for (const { type, name, data: answer } of readAnswers(data))
        if (type === 1 && answer.address && wanted.has(name.toLowerCase()))
          found.set(name.toLowerCase(), answer.address);
    });
  return found;
}

export async function hearServices(services: string[], ms = LISTEN_MS): Promise<Announced[]> {
  const found: Announced[] = [];
  const wanted = services
    .filter((service) => service.startsWith('_'))
    .map((service) => service.replace(/\.local\.?$/, ''));
  const words = services
    .filter((service) => service.startsWith('ssdp:'))
    .map((service) => service.slice(5).toLowerCase());
  const search = [
    'M-SEARCH * HTTP/1.1',
    'HOST: 239.255.255.250:1900',
    'MAN: "ssdp:discover"',
    'MX: 2',
    'ST: ssdp:all',
    '',
    '',
  ].join('\r\n');
  await Promise.all([
    wanted.length
      ? shout(
          5353,
          '224.0.0.251',
          [writeQuestion(wanted.map((service) => `${service}.local`))],
          ms,
          (data, from) => void found.push(...joinAnswers(readAnswers(data), from, wanted)),
        )
      : undefined,
    words.length
      ? shout(1900, '239.255.255.250', [Buffer.from(search)], ms, (data, from) => {
          const text = Buffer.from(data).toString('utf8').toLowerCase();
          const word = words.find((one) => text.includes(one));
          if (word) found.push({ service: `ssdp:${word}`, host: from });
        })
      : undefined,
  ]);
  const unique = new Map(found.map((one) => [`${one.service} ${one.host} ${one.port ?? ''}`.toLowerCase(), one]));
  return [...unique.values()];
}
