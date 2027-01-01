import type { RunChunk, RunOptions, Shell } from '@labstead/sdk';
import type { Held } from '../act/find.ts';
import { isDesktop, isRootless, readInfo } from '../collect/machine.ts';
import { toBytes } from '../engine/bytes.ts';
import { explain } from '../engine/errors.ts';
import type { AnyLab, HostConfig } from '../engine/types.ts';
import { runInPart } from '../talk/exec.ts';
import { createHelper, openHelper, runHelper } from './helper.ts';
import { imageWithShell } from './images.ts';

const YEAR = 60 * 24 * 365;
const paths = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/run/current-system/sw/bin:/snap/bin';
const guard = `exec 3<&0
input=/tmp/input
head -c "$1" <&3 >"$input"
nsenter -t 1 -m -u -i -n -p -- sh -c "$2" <"$input" 3<&- &
work=$!
(cat <&3 >/dev/null
kill -TERM $(cat "/proc/$work/task/$work/children")
sleep 5
kill -9 "$work") 2>/dev/null &
wait "$work"`;
const enter = ['nsenter', '-t', '1', '-m', '-u', '-i', '-n', '-p', '--'];
const whole: HostConfig = {
  Privileged: true,
  PidMode: 'host',
  NetworkMode: 'host',
  IpcMode: 'host',
  UsernsMode: 'host',
};

async function checkHost(lab: AnyLab): Promise<void> {
  const info = await readInfo(lab);
  if (isDesktop(info))
    throw new Error(
      'Docker Desktop runs in a hidden virtual machine, so commands cannot reach the computer itself. Add the computer with SSH',
    );
  if (isRootless(info))
    throw new Error(
      'Docker runs without root rights here, so commands cannot run on the machine itself. Add the machine with SSH',
    );
}

const envOf = (env: Record<string, string> = {}) =>
  Object.entries({ PATH: paths, HOME: '/root', LANG: 'C.UTF-8', ...env }).map(([name, value]) => `${name}=${value}`);

const secondsOf = (time: string | undefined) => {
  const [, amount, unit = ''] = /^(\d+)(s|m|h|d)$/.exec(time ?? '') ?? [];
  return amount === undefined ? undefined : Number(amount) * ({ s: 1, m: 60, h: 3600, d: 86_400 }[unit] ?? 1);
};

async function* runOnMachine(
  lab: AnyLab,
  { command, options = {} }: { command: string; options?: RunOptions },
): AsyncGenerator<RunChunk> {
  await checkHost(lab);
  const decoders = { out: new TextDecoder(), err: new TextDecoder() };
  const seconds = secondsOf(options.timeout);
  const input = toBytes(options.input ?? '');
  const plan = {
    use: 'run',
    image: await imageWithShell(lab),
    entrypoint: ['sh', '-c', guard, 'run'],
    cmd: [`${input.byteLength}`, command],
    env: envOf(options.env),
    host: whole,
    hold: true,
    minutes: seconds === undefined ? YEAR : Math.ceil(seconds / 60) + 5,
  };
  try {
    for await (const chunk of runHelper(lab, plan, input)) {
      if ('code' in chunk) yield { code: chunk.code };
      else if (chunk.error) yield { err: decoders.err.decode(chunk.data, { stream: true }) };
      else yield { out: decoders.out.decode(chunk.data, { stream: true }) };
    }
  } catch (error) {
    lab.signal.throwIfAborted();
    throw explain(error, 'Command on the machine');
  }
}

export const run = (lab: AnyLab, asked: { item: Held; command: string; options?: RunOptions }) =>
  asked.item.kind === 'part' ? runInPart(lab, asked) : runOnMachine(lab, asked);

export async function openHostShell(lab: AnyLab, cols: number, rows: number): Promise<Shell> {
  await checkHost(lab);
  const shell = 'cd /root 2>/dev/null; if command -v bash >/dev/null; then exec bash -l; else exec sh -l; fi';
  const id = await createHelper(lab, {
    use: 'terminal',
    image: await imageWithShell(lab),
    entrypoint: enter,
    cmd: ['sh', '-c', shell],
    env: [...envOf(), 'TERM=xterm-256color', 'COLORTERM=truecolor'],
    host: { ...whole, AutoRemove: true },
    stdin: true,
    tty: true,
    minutes: 60 * 24,
  });
  const pipe = await openHelper(lab, id, { stdin: true });
  const resize = async (width: number, height: number) => {
    await lab.post(`/containers/${id}/resize`, undefined, { query: { w: width, h: height }, ok: [404, 409, 500] });
  };
  await resize(cols, rows);
  return Object.assign(pipe, { resize });
}
