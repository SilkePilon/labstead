import { BoxError } from '@labstead/sandbox';
import { type FaultCode, isFault } from '@labstead/sdk/runtime';
import { messageOf, Problem, type ProblemStatus } from '../problem.ts';

export interface Fault {
  code: FaultCode | 'box' | 'plugin';
  text: string;
  wide: boolean;
  restarted: boolean;
}

const wide = new Set<Fault['code']>(['name', 'refused', 'connect', 'certificate', 'changed', 'timeout', 'login']);
const boxTexts: Partial<Record<BoxError['code'], string>> = {
  BOX_MEMORY: 'The plugin used too much memory and was stopped',
  BOX_STACK: 'The plugin called itself too deeply and was stopped',
  BOX_SLICE: 'The plugin kept the processor busy for too long',
  BOX_RUNAWAY: 'The plugin did not stop and was ended',
  BOX_STUCK: 'The plugin got stuck and was stopped',
  BOX_TIMEOUT: 'No answer in time',
  BOX_LIMIT: 'The plugin handled too much at the same time',
  BOX_ENGINE: 'The engine for plugins does not start',
};
const statuses: Partial<Record<Fault['code'], ProblemStatus>> = {
  missing: 404,
  denied: 403,
  blocked: 403,
  input: 422,
  timeout: 504,
  large: 413,
  limit: 429,
  plugin: 500,
  box: 500,
};
const LONGEST = 300;
const short = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text);

export function readFault(error: unknown): Fault {
  if (error instanceof BoxError) {
    const code = error.code === 'BOX_TIMEOUT' ? 'timeout' : error.code === 'BOX_ABORTED' ? 'stopped' : 'box';
    const text = boxTexts[error.code] ?? short(error.message);
    return { code, text, wide: code === 'timeout', restarted: error.code === 'BOX_RESTARTED' };
  }
  const code = (error as { code?: unknown } | undefined)?.code;
  const found = isFault(code) ? code : 'plugin';
  return { code: found, text: short(messageOf(error)), wide: wide.has(found), restarted: false };
}

export function asProblem(error: unknown): Problem {
  if (error instanceof Problem) return error;
  const { code, text } = readFault(error);
  return new Problem(statuses[code] ?? 502, code, text);
}
