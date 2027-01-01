import { HostError, type RunChunk, type RunOptions, type RunResult, type Shell, type Socket } from '@labstead/sdk';
import { type AnyLab, explain } from '../api/client.ts';
import { pathOf, resources } from '../api/resources.ts';

export interface Place {
  space: string;
  pod: string;
  container?: string | undefined;
}
const IN = 0;
const OUT = 1;
const ERR = 2;
const STATUS = 3;
const RESIZE = 4;
const CLOSE = 255;
const PROTOCOLS = ['v5.channel.k8s.io', 'v4.channel.k8s.io'];
const PART = 32 * 1024;

const encoder = new TextEncoder();
const frame = (channel: number, data: Uint8Array): Uint8Array => {
  const whole = new Uint8Array(data.byteLength + 1);
  whole[0] = channel;
  whole.set(data, 1);
  return whole;
};
const toBytes = (data: string | Uint8Array) => (typeof data === 'string' ? encoder.encode(data) : data);

async function open(
  lab: AnyLab,
  place: Place,
  command: string[],
  options: { stdin: boolean; tty: boolean },
): Promise<Socket> {
  const query = new URLSearchParams();
  for (const word of command) query.append('command', word);
  if (place.container) query.set('container', place.container);
  query.set('stdout', 'true');
  query.set('stdin', String(options.stdin));
  query.set('tty', String(options.tty));
  if (!options.tty) query.set('stderr', 'true');
  try {
    return await lab.socket(`${pathOf(resources.pods, place.space, place.pod, 'exec')}?${query}`, {
      protocols: PROTOCOLS,
    });
  } catch (error) {
    throw explain(error);
  }
}

async function sendInput(socket: Socket, input: string | Uint8Array): Promise<void> {
  const bytes = toBytes(input);
  for (let at = 0; at < bytes.byteLength; at += PART) await socket.send(frame(IN, bytes.subarray(at, at + PART)));
  await socket.send(Uint8Array.of(CLOSE, IN));
}

interface Status {
  status?: string;
  message?: string;
  details?: { causes?: { reason?: string; message?: string }[] };
}
function codeOf(text: string): number {
  const { status, message = '', details } = JSON.parse(text) as Status;
  if (status === 'Success') return 0;
  const code = details?.causes?.find(({ reason }) => reason === 'ExitCode')?.message;
  if (code !== undefined) return Number(code);
  if (/executable file not found|no such file or directory|StartError/.test(message))
    throw new HostError('missing', 'The program does not exist in this container');
  throw new HostError('service', message || 'The command could not start');
}

export interface RawChunk {
  channel: 'out' | 'err';
  data: Uint8Array;
}
export async function* execRaw(
  lab: AnyLab,
  place: Place,
  command: string[],
  options: RunOptions = {},
): AsyncGenerator<RawChunk | { code: number }> {
  const socket = await open(lab, place, command, { stdin: options.input !== undefined, tty: false });
  options.signal?.addEventListener('abort', () => socket.close());
  let code: number | undefined;
  try {
    const sending = options.input === undefined ? undefined : sendInput(socket, options.input).catch(() => {});
    for await (const message of socket) {
      const bytes = toBytes(message);
      const [channel] = bytes;
      const data = bytes.subarray(1);
      if (channel === STATUS) {
        code = codeOf(new TextDecoder().decode(data));
        break;
      }
      if (data.byteLength > 0 && (channel === OUT || channel === ERR))
        yield { channel: channel === OUT ? 'out' : 'err', data };
    }
    await sending;
  } finally {
    socket.close();
  }
  if (code === undefined) throw new HostError('connect', 'The connection to the container was closed');
  yield { code };
}

export async function* execText(
  lab: AnyLab,
  place: Place,
  command: string[],
  options: RunOptions = {},
): AsyncGenerator<RunChunk> {
  const decoders = { out: new TextDecoder(), err: new TextDecoder() };
  for await (const chunk of execRaw(lab, place, command, options)) {
    if ('code' in chunk) {
      yield chunk;
      continue;
    }
    const text = decoders[chunk.channel].decode(chunk.data, { stream: true });
    if (text) yield chunk.channel === 'out' ? { out: text } : { err: text };
  }
}

export async function exec(lab: AnyLab, place: Place, command: string[], options: RunOptions = {}): Promise<RunResult> {
  const result = { code: 0, out: '', err: '' };
  for await (const chunk of execText(lab, place, command, options)) {
    if ('code' in chunk) result.code = chunk.code;
    else if ('out' in chunk) result.out += chunk.out;
    else result.err += chunk.err;
  }
  return result;
}

export async function openShell(
  lab: AnyLab,
  place: Place,
  command: string[],
  cols: number,
  rows: number,
): Promise<Shell> {
  const socket = await open(lab, place, command, { stdin: true, tty: true });
  const resize = (width: number, height: number) =>
    socket.send(frame(RESIZE, encoder.encode(JSON.stringify({ Width: width, Height: height }))));
  await resize(cols, rows);
  const messages = socket[Symbol.asyncIterator]();
  async function* read(): AsyncGenerator<Uint8Array> {
    for (let step = await messages.next(); !step.done; step = await messages.next()) {
      const bytes = toBytes(step.value);
      if (bytes[0] === STATUS) {
        codeOf(new TextDecoder().decode(bytes.subarray(1)));
        return;
      }
      if (bytes.byteLength > 1) yield bytes.slice(1);
    }
  }
  const reading = read();
  return {
    [Symbol.asyncIterator]: () => reading,
    send: async (data) => {
      const bytes = toBytes(data);
      for (let at = 0; at < bytes.byteLength; at += PART) await socket.send(frame(IN, bytes.subarray(at, at + PART)));
    },
    end: async () => socket.close(),
    close: () => socket.close(),
    resize,
  };
}
