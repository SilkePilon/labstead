import type { CallName } from '@labstead/protocol';
import { faultOf, run } from './call';

export type ReadState = 'loading' | 'ready' | 'none' | 'lost';
interface Answer {
  state: ReadState;
  data?: unknown;
  fault?: string;
  at: number;
}
const LIMIT = 120;
const answers = new Map<string, Answer>();
const asking = new Map<string, Promise<void>>();
const waiting = new Map<string, Set<() => void>>();

export const answerOf = (key: string) => answers.get(key);
export function hear(key: string, tell: () => void) {
  const group = waiting.get(key) ?? new Set();
  waiting.set(key, group.add(tell));
  return () => void group.delete(tell);
}
export function load(key: string, name: CallName, input: unknown): Promise<void> {
  const busy = asking.get(key);
  if (busy) return busy;
  const settle = (answer: Answer) => {
    asking.delete(key);
    answers.delete(key);
    answers.set(key, answer);
    if (answers.size > LIMIT) answers.delete(answers.keys().next().value!);
    for (const tell of waiting.get(key) ?? []) tell();
  };
  const work = run(name, input as never).then(
    (data) => settle({ state: 'ready', data, at: Date.now() }),
    (error) => settle({ ...answers.get(key), state: 'lost', fault: faultOf(error), at: Date.now() }),
  );
  asking.set(key, work);
  return work;
}
export function renew(key: string, name: CallName, input: unknown): Promise<void> {
  const busy = asking.get(key);
  return busy ? busy.then(() => load(key, name, input)) : load(key, name, input);
}
