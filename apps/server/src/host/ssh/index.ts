import type { Value } from '@labstead/sandbox';
import type { RunChunk, RunOptions } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';
import type { ClientChannel } from 'ssh2';
import { asFault } from '../faults.ts';
import { Inflow, tight } from '../streams/inflow.ts';
import { Mailbox } from '../streams/mailbox.ts';
import { asBytes, pump } from '../streams/pump.ts';
import type { Work } from '../work.ts';
import { runCommand, startCommand, textChunks } from './command.ts';
import { readFile, writeFile } from './files.ts';

const RUN_MS = 60_000;
const FILE_MS = 60_000;

async function within<T>(
  work: Work,
  time: string | undefined,
  usual: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = work.within(time, usual);
  try {
    return await run(limit.signal);
  } catch (error) {
    if (limit.signal.aborted && !work.signal.aborted)
      throw new HostError('timeout', `${work.state.ssh.name}: no answer in time`);
    throw asFault(error, work.state.ssh.name);
  } finally {
    limit.clear();
  }
}

const fillInput = (work: Work, options: RunOptions): RunOptions =>
  options.input === undefined || options.input === null
    ? { ...options, input: undefined }
    : { ...options, input: work.vault.fillBytes(options.input) };

export const sshRun = (work: Work, command: string, options: RunOptions): Promise<Value> =>
  within(work, options.timeout, RUN_MS, async (signal) => {
    const leave = await work.allowance.requests.enter(signal);
    try {
      const { code, out, err } = await runCommand(
        work.state.ssh,
        work.vault.fillCommand(command),
        fillInput(work, options),
        signal,
      );
      await work.allowance.spend(out.length + err.length);
      return { code, out: work.redactor.text(out), err: work.redactor.text(err) };
    } finally {
      leave();
    }
  });

export async function sshStream(work: Work, command: string, options: RunOptions): Promise<Value> {
  const release = work.allowance.hold('stream');
  const time = options.timeout ? work.within(options.timeout, 0) : undefined;
  const closing = new AbortController();
  const signal = AbortSignal.any([work.signal, closing.signal, ...(time ? [time.signal] : [])]);
  let channel: ClientChannel | undefined;
  const box = new Mailbox<RunChunk>({
    signal: work.allowance.signal,
    full: () => channel?.pause(),
    empty: () => channel?.resume(),
    close: () => {
      release();
      time?.clear();
      closing.abort();
    },
  });
  const chunks = textChunks(
    (chunk) => box.put(chunk),
    (text) => work.redactor.text(text),
  );
  try {
    const running = await startCommand(
      work.state.ssh,
      work.vault.fillCommand(command),
      fillInput(work, options),
      signal,
      chunks,
    );
    channel = running.channel;
    running.ended.then(
      (code) => {
        chunks.flush();
        box.put({ code });
        box.end();
      },
      (error) => box.end(error),
    );
    return box;
  } catch (error) {
    void box.return();
    throw asFault(error, work.state.ssh.name);
  }
}

interface Size {
  cols: number;
  rows: number;
}

export async function sshShell(
  work: Work,
  { cols = 80, rows = 24, command }: Partial<Size> & { command?: string },
  outgoing: AsyncIterable<unknown>,
): Promise<Value> {
  const release = work.allowance.hold('socket');
  const line = work.state.ssh;
  try {
    const channel = command
      ? await line.exec(work.vault.fillCommand(command), work.signal, { cols, rows })
      : await line.session<ClientChannel>(
          (client, done) => client.shell({ cols, rows, term: 'xterm-256color' }, done),
          work.signal,
        );
    channel.stderr.resume();
    void pump(outgoing, channel, (part) => {
      if (typeof part === 'string' || part instanceof Uint8Array) return asBytes(part);
      const size = part as Size;
      channel.setWindow(size.rows, size.cols, 0, 0);
      return undefined;
    });
    return new Inflow<Uint8Array>(channel, {
      allowance: work.allowance,
      where: line.name,
      change: (chunk) => [tight(chunk)],
      close: () => {
        release();
        channel.destroy();
      },
    });
  } catch (error) {
    release();
    throw asFault(error, line.name);
  }
}

export const sshRead = (work: Work, path: string): Promise<Value> =>
  within(work, undefined, FILE_MS, async (signal) => {
    const data = await readFile(work.state.ssh, path, signal);
    await work.allowance.spend(data.length);
    return tight(data);
  });

export const sshWrite = (work: Work, path: string, data: string | Uint8Array): Promise<Value> =>
  within(work, undefined, FILE_MS, async (signal) => {
    await writeFile(work.state.ssh, path, asBytes(work.vault.fillBytes(data)), signal);
    return null;
  });
