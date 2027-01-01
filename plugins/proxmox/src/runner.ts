import { HostError, type Item, type RunChunk, type RunOptions } from '@labstead/sdk';
import { read, write } from './api.ts';
import { ready } from './basics.ts';
import { nodeOf } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { isGuest, ownId, readPlace } from './places.ts';
import { guestPath } from './power.ts';
import { needSsh, quote, sshStream } from './ssh.ts';

interface Exit {
  exited: number | boolean;
  exitcode?: number;
  signal?: number;
  'out-data'?: string;
  'err-data'?: string;
}

const MOST_INPUT = 64 * 1024;
const FIRST_LOOKS = 8;
const LOOK_INSIDE_AFTER = 3;
const SPARE_SECONDS = 15;
const LONGEST = '12h';
const TIMED_OUT = new Set([124, 137, 143]);
const units: Record<string, number> = { s: 1, m: 60, h: 3600 };

const secondsOf = (time: string | undefined) => {
  const [, amount, unit = 's'] = /^(\d+)([smh])$/.exec(time ?? '') ?? [];
  return amount === undefined ? undefined : Number(amount) * units[unit]!;
};
const withVariables = (command: string, env: Record<string, string> = {}) =>
  [...Object.entries(env).map(([name, value]) => `export ${name}=${quote(value)};`), command].join(' ');

const limited = (command: string, seconds: number | undefined) => {
  if (seconds === undefined) return command;
  const inside = `/bin/sh -c ${quote(command)}`;
  return `if command -v timeout >/dev/null; then timeout -k 5 ${seconds} ${inside}; else ${inside}; fi`;
};

const fromBytes = (raw: string): string => {
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) {
    const code = raw.charCodeAt(index);
    if (code > 255) return raw;
    bytes[index] = code;
  }
  return new TextDecoder().decode(bytes);
};
const toBytes = (input: string | Uint8Array): string => {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return raw;
};

const wrap = (folder: string, command: string) =>
  [
    `umask 077; mkdir ${folder} || exit 125;`,
    `/bin/sh -c ${quote(command)} >${folder}/out 2>${folder}/err; code=$?;`,
    `cat ${folder}/out; cat ${folder}/err >&2; rm -rf ${folder}; exit $code`,
  ].join(' ');

async function inGuest(lab: ProxmoxLab, path: string, command: string, input?: string): Promise<number> {
  const params = { command: ['/bin/sh', '-c', command], 'input-data': input };
  return (await write<{ pid: number }>(lab, 'POST', `${path}/agent/exec`, params)).pid;
}
const lookAt = (lab: ProxmoxLab, path: string, pid: number) => read<Exit>(lab, `${path}/agent/exec-status`, { pid });

async function finish(lab: ProxmoxLab, path: string, command: string): Promise<Exit> {
  const pid = await inGuest(lab, path, command);
  for (;;) {
    const exit = await lookAt(lab, path, pid);
    if (exit.exited) return exit;
    await lab.sleep('200ms');
  }
}

class Sent {
  bytes = 0;

  lines(raw: string): string {
    const whole = raw.slice(0, raw.lastIndexOf('\n') + 1);
    this.bytes += whole.length;
    return fromBytes(whole);
  }

  rest(raw: string): string {
    return fromBytes(raw.slice(this.bytes));
  }
}

async function* runByAgent(
  lab: ProxmoxLab,
  path: string,
  command: string,
  options: RunOptions,
): AsyncGenerator<RunChunk> {
  const input = options.input ? toBytes(options.input) : undefined;
  if (input && input.length > MOST_INPUT) throw new HostError('large', 'The guest agent takes at most 64 KB of input');
  const folder = `/tmp/.labstead-${crypto.randomUUID()}`;
  const seconds = secondsOf(options.timeout);
  const deadline = seconds === undefined ? Number.POSITIVE_INFINITY : Date.now() + seconds * 1000;
  const pid = await inGuest(lab, path, wrap(folder, withVariables(command, options.env)), input);
  const out = new Sent();
  const err = new Sent();
  for (let looks = 0; ; looks++) {
    const exit = await lookAt(lab, path, pid);
    if (exit.exited) {
      const lastOut = out.rest(exit['out-data'] ?? '');
      const lastErr = err.rest(exit['err-data'] ?? '');
      if (lastOut) yield { out: lastOut };
      if (lastErr) yield { err: lastErr };
      yield { code: exit.exitcode ?? 128 + (exit.signal ?? 0) };
      return;
    }
    if (Date.now() > deadline || options.signal?.aborted) {
      const stop = `pkill -TERM -P ${pid} 2>/dev/null; kill ${pid} 2>/dev/null; rm -rf ${folder}`;
      await finish(lab, path, stop).catch(() => {});
      throw new HostError(options.signal?.aborted ? 'stopped' : 'timeout', 'The command was stopped');
    }
    await lab.sleep(looks < FIRST_LOOKS ? 150 : 1000);
    if (looks < FIRST_LOOKS + LOOK_INSIDE_AFTER || looks % 2 === 1) continue;
    const look = `tail -c +${out.bytes + 1} ${folder}/out 2>/dev/null; tail -c +${err.bytes + 1} ${folder}/err >&2 2>/dev/null; true`;
    const inside = await finish(lab, path, look);
    const moreOut = out.lines(inside['out-data'] ?? '');
    const moreErr = err.lines(inside['err-data'] ?? '');
    if (moreOut) yield { out: moreOut };
    if (moreErr) yield { err: moreErr };
  }
}

export async function* run(
  lab: ProxmoxLab,
  { item, command, options }: { item: Item; command: string; options: RunOptions },
): AsyncGenerator<RunChunk> {
  await ready(lab);
  const place = readPlace(ownId(item, lab.connection.id));
  if (isGuest(place) && place.type === 'qemu') {
    yield* runByAgent(lab, guestPath(place), command, options);
    return;
  }
  await needSsh(lab, isGuest(place) ? 'Running commands in a container' : 'Running commands on a node');
  const { env, timeout, ...rest } = options;
  const seconds = secondsOf(timeout);
  const whole = withVariables(limited(command, seconds), env);
  const node = isGuest(place) ? nodeOf(place.vmid) : place.node;
  const inside = isGuest(place) ? `pct exec ${place.vmid} -- /bin/sh -c ${quote(whole)}` : `/bin/sh -c ${quote(whole)}`;
  const started = Date.now();
  const limit = seconds === undefined ? undefined : `${seconds + SPARE_SECONDS}s`;
  for await (const chunk of sshStream(lab, node, inside, { ...rest, timeout: limit ?? LONGEST })) {
    const late = seconds !== undefined && Date.now() - started >= seconds * 1000;
    if ('code' in chunk && late && TIMED_OUT.has(chunk.code)) throw new HostError('timeout', 'The command was stopped');
    yield chunk;
  }
}

export async function runToEnd(lab: ProxmoxLab, item: Item, command: string, timeout = '20s') {
  const result = { out: '', err: '', code: 0 };
  for await (const chunk of run(lab, { item, command, options: { timeout } })) {
    if ('out' in chunk) result.out += chunk.out;
    else if ('err' in chunk) result.err += chunk.err;
    else result.code = chunk.code;
  }
  return result;
}
