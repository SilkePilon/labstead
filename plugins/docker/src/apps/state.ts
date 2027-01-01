import type { Inspect } from '../engine/types.ts';
import { isOneOff } from './labels.ts';
import type { Unit } from './unit.ts';

export type State = 'running' | 'starting' | 'stopped' | 'down';
export interface Condition {
  state: State;
  since?: number;
  problem?: string;
  exitCode?: number;
  detail?: string;
}

const DAY = 86_400_000;
const stoppedCodes = new Set([0, 130, 137, 143]);

export const readTime = (text: string | undefined) => {
  const time = text && !text.startsWith('0001') ? Date.parse(text) : Number.NaN;
  return Number.isFinite(time) ? time : undefined;
};

const firstLine = (text: string | undefined) =>
  text
    ?.split('\n')
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, 160);

const exitOf = (status: string) => {
  const code = /\((\d+)\)/.exec(status)?.[1];
  return code === undefined ? undefined : Number(code);
};

const codes: Record<number, string> = {
  125: 'The container could not start',
  126: 'The start command cannot run',
  127: 'The start command does not exist',
  139: 'The program crashed (segmentation fault)',
};
const engineFault = (text: string | undefined) =>
  text &&
  /failed to create task|task \S+ already exists|OCI runtime create failed: .*container with id exists/i.test(text)
    ? 'Docker could not start the container again'
    : firstLine(text);
const reasonOf = (code: number, details: Inspect | undefined) =>
  details?.State.OOMKilled ? 'Out of memory' : engineFault(details?.State.Error) || codes[code] || `Exit code ${code}`;

function sick(details: Inspect | undefined): Pick<Condition, 'problem' | 'detail'> {
  const detail = firstLine(details?.State.Health?.Log?.at(-1)?.Output);
  return { problem: 'Health check failed', ...(detail ? { detail } : {}) };
}

function ended(unit: Unit): Condition {
  const { details, seen, labels } = unit;
  const code = details?.State.ExitCode ?? exitOf(seen.Status) ?? 0;
  const since = readTime(details?.State.FinishedAt);
  const policy = details?.HostConfig.RestartPolicy?.Name ?? '';
  const keepsRunning = policy === 'always' || policy === 'unless-stopped';
  const fault = details?.State.Error !== undefined && details.State.Error !== '';
  const meant = (keepsRunning && !fault) || (stoppedCodes.has(code) && !details?.State.OOMKilled);
  const old = since !== undefined && Date.now() - since > 7 * DAY;
  const base = { ...(since === undefined ? {} : { since }), exitCode: code };
  if (meant || old || isOneOff(labels)) return { state: 'stopped', ...base };
  return { state: 'down', ...base, problem: reasonOf(code, details) };
}

export function readState(unit: Unit): Condition {
  const { seen, details } = unit;
  const startedAt = readTime(details?.State.StartedAt);
  const since = startedAt === undefined ? {} : { since: startedAt };
  switch (seen.State) {
    case 'running': {
      const health = /\((healthy|unhealthy|health: starting)\)/.exec(seen.Status)?.[1] ?? details?.State.Health?.Status;
      if (health === 'unhealthy') return { state: 'down', ...since, ...sick(details) };
      const unchecked =
        !details?.State.Health?.Log?.length && startedAt !== undefined && Date.now() - startedAt > 300_000;
      return {
        state: (health === 'health: starting' || health === 'starting') && !unchecked ? 'starting' : 'running',
        ...since,
      };
    }
    case 'restarting': {
      const exitCode = details?.State.ExitCode ?? exitOf(seen.Status) ?? 0;
      const stopped = readTime(details?.State.FinishedAt);
      return {
        state: 'down',
        ...(stopped === undefined ? {} : { since: stopped }),
        exitCode,
        problem: `${reasonOf(exitCode, details)}, restarts again and again`,
      };
    }
    case 'paused':
      return { state: 'stopped', ...since, problem: 'Paused' };
    case 'created': {
      const error = firstLine(details?.State.Error);
      return error ? { state: 'down', problem: error } : { state: 'stopped' };
    }
    case 'dead':
      return { state: 'down', problem: 'Docker could not remove the container' };
    case 'removing':
    case 'stopping':
      return { state: 'stopped' };
    default:
      return ended(unit);
  }
}

const order: State[] = ['down', 'starting', 'running', 'stopped'];

export function joinStates(main: Condition, others: { name: string; condition: Condition }[]): Condition {
  if (main.state !== 'running') return main;
  const worst = others
    .filter(({ condition }) => condition.state === 'down' || condition.state === 'starting')
    .sort((a, b) => order.indexOf(a.condition.state) - order.indexOf(b.condition.state))[0];
  if (!worst) return main;
  const { state, since, problem } = worst.condition;
  return {
    state,
    ...(since === undefined ? {} : { since }),
    ...(problem ? { problem: `${worst.name}: ${problem}` } : {}),
  };
}
