import type { Task } from '@labstead/protocol';
import type { Item, Permission } from '@labstead/sdk';
import { messageOf, Problem } from '../../problem.ts';
import { stricter } from './sight.ts';
import { oneLine, redact } from './text.ts';
import { type Hand, Refusal, type Told } from './types.ts';

const WAIT = 90_000;
const SPLIT = /[^\p{L}\p{N}]+/u;
export const isNamed = (asked: string, item: Pick<Item, 'id' | 'name'>) => {
  const words = ` ${asked.toLowerCase().split(SPLIT).join(' ')} `;
  return [item.id, item.name].some((name) => {
    const own = name.toLowerCase().split(SPLIT).filter(Boolean).join(' ');
    return own.length > 1 && words.includes(` ${own} `);
  });
};

export interface Deed {
  label: string;
  permission: Permission;
  rule: 'allow' | 'ask' | 'block';
  action: string;
  app?: string;
  item?: Item;
  on?: Task['on'];
  input?: Record<string, unknown>;
  start(approval: boolean): Promise<Task> | Task;
}

const rulePlus = (hand: Hand, deed: Deed) => {
  if (hand.from === 'agent') return deed.rule;
  const careful = hand.from === 'report' || (hand.foreign && !(deed.item && isNamed(hand.asked, deed.item)));
  return careful ? stricter(deed.rule, 'ask') : deed.rule;
};
const until = async (hand: Hand, task: Task) => {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<Task>((done) => {
    timer = setTimeout(() => done(hand.core.tasks.get(task.id) ?? task), WAIT);
  });
  const stopped = new Promise<Task>((done) =>
    hand.signal.addEventListener('abort', () => done(hand.core.tasks.get(task.id) ?? task), { once: true }),
  );
  try {
    return await Promise.race([hand.core.tasks.wait(task.id), late, stopped]);
  } finally {
    clearTimeout(timer);
  }
};
export const outcome = (task: Task): string => {
  const what = oneLine(task.what, 120);
  const note = task.note ? ` ${oneLine(redact(task.note), 300)}` : '';
  switch (task.state) {
    case 'done':
      return `Done: ${what}.${note}`;
    case 'failed':
      return `Failed: ${what}. ${oneLine(redact(task.fault ?? 'No reason was given'), 400)}${note}`;
    case 'declined':
      return `Declined: ${what}. Nothing was changed. Do not try it again.${note}`;
    case 'stopped':
      return `Stopped: ${what}.${note}`;
    default:
      return `Still running: ${what}. Task ${task.id}.${note}`;
  }
};

export async function perform(hand: Hand, deed: Deed): Promise<Told> {
  const rule = rulePlus(hand, deed);
  const person = hand.acts.me;
  if (rule === 'block') {
    const own = hand.from === 'chat' && hand.core.access.rule(person, deed.permission, deed.app) === 'allow';
    if (!own) throw new Refusal(`This account may not do that: ${deed.label}`);
    hand.show({
      type: 'blocked',
      action: deed.action,
      label: deed.label,
      ...(deed.on ? { on: deed.on } : {}),
      ...(deed.input ? { input: deed.input } : {}),
      permission: deed.permission,
    });
    return {
      text: `Not done: the permission mode of the chat does not allow "${deed.label}". A card with this action is now next to the answer, where the user can allow it. Do not try another way.`,
      done: `Proposed: ${deed.label}`,
    };
  }
  let task: Task;
  try {
    task = await deed.start(rule === 'ask');
  } catch (error) {
    if (error instanceof Problem) throw new Refusal(`Not done: ${error.message}`);
    throw new Refusal(`Not done: ${oneLine(redact(messageOf(error)), 300)}`);
  }
  if (task.state === 'approval' && hand.from === 'agent') {
    await hand.core.api.call('tasks.stop', { id: task.id }, hand.who).catch(() => {});
    throw new Refusal(
      'This action needs the approval of a person and agents can not ask for one. Nothing was changed.',
    );
  }
  if (task.state === 'approval') {
    hand.show({ type: 'approval', task: task.id });
    return {
      text: `"${deed.label}" now waits for the approval of a person. The card is next to the answer. It is NOT done yet, so do not say that it is. Finish the answer, it continues by itself after the decision.`,
      done: `Requested approval: ${deed.label}`,
    };
  }
  const ended = await until(hand, task);
  return {
    text: outcome(ended),
    done: ended.state === 'done' ? oneLine(ended.what, 80) : `${deed.label}: ${ended.state}`,
  };
}
