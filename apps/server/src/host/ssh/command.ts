import { StringDecoder } from 'node:string_decoder';
import type { RunChunk, RunOptions, RunResult } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import type { ClientChannel } from 'ssh2';
import { stopReason } from '../faults.ts';
import { LARGEST_ANSWER } from '../limits.ts';
import { exitCode, type SshLine } from './line.ts';
import { quote, writeVariables } from './quote.ts';
import { type Plan, planRoot } from './root.ts';

export interface Output {
  out(data: Buffer): void;
  err(data: Buffer): void;
}
export interface Running {
  channel: ClientChannel;
  ended: Promise<number>;
}

const GATE_TEXT = 8192;

async function makePlan(line: SshLine, command: string, { root, env }: RunOptions, signal: AbortSignal): Promise<Plan> {
  const script = `${writeVariables(env)}${command}`;
  if (root) return planRoot(line, script, signal);
  return { command: script === command ? command : `sh -c ${quote(script)}`, terminal: false };
}

function passGate(
  channel: ClientChannel,
  plan: Plan,
  line: SshLine,
  output: Output,
  open: () => void,
  fail: (error: HostError) => void,
) {
  const { started, asks, password } = plan.gate!;
  let text = Buffer.alloc(0);
  let asked = 0;
  let passed = false;
  const onward = plan.terminal ? output.out : output.err;
  return (data: Buffer) => {
    if (passed) return onward(data);
    text = Buffer.concat([text, data]);
    const at = text.indexOf(started);
    if (at >= 0) {
      passed = true;
      const rest = text.subarray(at + started.length);
      if (rest.length > 0) onward(rest);
      return open();
    }
    if (asks.test(text.toString())) {
      if (++asked > 1) return fail(new HostError('login', `${line.name}: the password for root is wrong`));
      text = Buffer.alloc(0);
      channel.write(`${password}\n`);
    } else if (text.length > GATE_TEXT) text = text.subarray(-GATE_TEXT);
  };
}

export async function startCommand(
  line: SshLine,
  command: string,
  options: RunOptions,
  signal: AbortSignal,
  output: Output,
): Promise<Running> {
  const plan = await makePlan(line, command, options, signal);
  if (plan.terminal && options.input !== undefined) {
    throw new HostError('input', `${line.name}: doas with a password cannot pass input to a command`);
  }
  const channel = await line.exec(plan.command, signal, plan.terminal ? { cols: 500, rows: 50 } : undefined);
  const ended = new Promise<number>((resolve, reject) => {
    const sendInput = () => {
      if (!plan.terminal) channel.end(options.input);
    };
    const fail = (error: HostError) => {
      reject(error);
      channel.destroy();
    };
    const stop = () => {
      channel.signal('TERM');
      fail(stopReason(signal));
    };
    const gate = plan.gate ? passGate(channel, plan, line, output, sendInput, fail) : undefined;
    channel.on('data', plan.terminal && gate ? gate : output.out);
    channel.stderr.on('data', !plan.terminal && gate ? gate : output.err);
    channel.on('error', (error: Error) => fail(new HostError('connect', `${line.name}: ${error.message}`)));
    channel.on('close', () => {
      signal.removeEventListener('abort', stop);
      resolve(exitCode(channel));
    });
    signal.addEventListener('abort', stop, { once: true });
    if (!gate) sendInput();
  });
  ended.catch(() => {});
  return { channel, ended };
}

export async function runCommand(
  line: SshLine,
  command: string,
  options: RunOptions,
  signal: AbortSignal,
): Promise<RunResult> {
  const parts = { out: [] as Buffer[], err: [] as Buffer[] };
  let size = 0;
  let running: Running | undefined;
  let large = false;
  const keep = (list: Buffer[]) => (data: Buffer) => {
    size += data.length;
    if (size <= LARGEST_ANSWER) list.push(data);
    else if (!large) {
      large = true;
      running?.channel.destroy();
    }
  };
  running = await startCommand(line, command, options, signal, { out: keep(parts.out), err: keep(parts.err) });
  const code = await running.ended;
  if (large) throw new HostError('large', `${line.name}: the command writes more than ${LARGEST_ANSWER / 2 ** 20} MB`);
  return { code, out: Buffer.concat(parts.out).toString(), err: Buffer.concat(parts.err).toString() };
}

export function textChunks(put: (chunk: RunChunk) => void, clean: (text: string) => string) {
  const decoders = { out: new StringDecoder('utf8'), err: new StringDecoder('utf8') };
  const give = (name: 'out' | 'err', text: string) => {
    if (text) put((name === 'out' ? { out: clean(text) } : { err: clean(text) }) satisfies RunChunk);
  };
  return {
    out: (data: Buffer) => give('out', decoders.out.write(data)),
    err: (data: Buffer) => give('err', decoders.err.write(data)),
    flush: () => {
      give('out', decoders.out.end());
      give('err', decoders.err.end());
    },
  };
}
