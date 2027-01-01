import { withoutColors } from '../engine/bytes.ts';
import { frameLines, rawFrames, readFrames } from '../engine/frames.ts';
import type { AnyLab, Inspect } from '../engine/types.ts';
import { inspectNow } from './find.ts';

const SETTLE = 4000;
const SHOWN_LINES = 30;

export async function lastLines(lab: AnyLab, id: string, lines = 3): Promise<string> {
  const details = await inspectNow(lab, id);
  const answer = await lab.fetch(`/containers/${id}/logs`, { query: { stdout: true, stderr: true, tail: lines } });
  if (!answer.ok) return '';
  const found: string[] = [];
  const frames = details?.Config.Tty ? rawFrames(answer.chunks()) : readFrames(answer.chunks());
  for await (const { text } of frameLines(frames)) found.push(plain(text));
  return found.filter(Boolean).slice(-lines).join(' ').slice(0, 300);
}

export const plain = (text: string) => withoutColors(text).replace(/\r$/, '').trim();

async function showLines(lab: AnyLab, id: string, name: string, ended: boolean): Promise<void> {
  const details = await inspectNow(lab, id);
  const begun = Date.parse(details?.State.StartedAt ?? '');
  const which =
    ended || Number.isNaN(begun) ? { tail: SHOWN_LINES } : { tail: 'all', since: (begun / 1000).toFixed(3) };
  const query = { stdout: true, stderr: true, ...which };
  const answer = await lab.fetch(`/containers/${id}/logs`, { query, timeout: '10s' });
  if (!answer.ok) return;
  const frames = details?.Config.Tty ? rawFrames(answer.chunks()) : readFrames(answer.chunks());
  const lines: string[] = [];
  for await (const { text } of frameLines(frames)) {
    if (text.trim()) lines.push(`${name}  | ${text}`);
    if (lines.length >= SHOWN_LINES) break;
  }
  if (lines.length > 0) lab.print(lines.join('\n'));
}

async function fell(lab: AnyLab, { Id, State }: Inspect, name: string, code = State.ExitCode): Promise<Error> {
  const why = State.OOMKilled ? 'it ran out of memory' : State.Error || `it ended with exit code ${code}`;
  const said = await lastLines(lab, Id).catch(() => '');
  return new Error(`${name} does not stay running, ${why}${said ? `. Last lines: ${said}` : ''}`);
}

export interface WaitOptions {
  healthy?: boolean;
  seconds?: number;
}

export async function waitUntilUp(lab: AnyLab, id: string, name: string, options: WaitOptions = {}): Promise<void> {
  let ended = false;
  try {
    await watchStart(lab, id, name, options);
  } catch (error) {
    ended = true;
    throw error;
  } finally {
    if (!lab.signal.aborted) await showLines(lab, id, name, ended).catch(() => undefined);
  }
}

async function watchStart(
  lab: AnyLab,
  id: string,
  name: string,
  { healthy = true, seconds = 120 }: WaitOptions,
): Promise<void> {
  let shown: string | undefined;
  const startedAt = Date.now();
  let code: number | undefined;
  for (;;) {
    const details = await inspectNow(lab, id);
    if (!details) throw new Error(`${name} was removed while it started`);
    const { State, HostConfig, RestartCount, Config } = details;
    const passed = Date.now() - startedAt;
    if (State.ExitCode !== 0) code = State.ExitCode;
    if (!State.Running && !State.Restarting && State.ExitCode === 0 && HostConfig.RestartPolicy?.Name !== 'always')
      return;
    if ((State.Restarting && passed > SETTLE) || (!State.Running && !State.Restarting))
      throw await fell(lab, details, name, code);
    if (RestartCount > 1 && code !== undefined) throw await fell(lab, details, name, code);
    const health = State.Health?.Status;
    if (health && health !== 'none' && health !== shown) {
      const output = health === 'unhealthy' ? State.Health?.Log?.at(-1)?.Output.trim() : undefined;
      lab.print(`Health of ${name}: ${health}${output ? `, ${output}` : ''}`, output ? 'error' : undefined);
      shown = health;
    }
    const calm = passed > SETTLE && State.Running && RestartCount === 0;
    if (!healthy || !health || health === 'none') {
      if (calm || (State.Running && passed > SETTLE * 3)) return;
    } else if (health === 'healthy') return;
    else if (health === 'unhealthy') {
      const output = State.Health?.Log?.at(-1)?.Output.trim().slice(0, 300);
      throw new Error(`The health check of ${name} fails${output ? `: ${output}` : ''}`);
    }
    const { Interval = 30e9, StartPeriod = 0 } = Config.Healthcheck ?? {};
    const silent = !State.Health?.Log?.length && passed > (StartPeriod + Interval * 2) / 1e6 + 10_000;
    if (silent || passed > seconds * 1000) {
      lab.note(`${name} runs, but its health check has not passed yet`);
      return;
    }
    await lab.sleep(passed < SETTLE ? 400 : 1500);
  }
}
