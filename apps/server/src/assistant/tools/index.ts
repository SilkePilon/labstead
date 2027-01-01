import { z } from 'zod';
import { messageOf } from '../../problem.ts';
import { runAction } from './act.ts';
import { askQuestion } from './ask.ts';
import { listChanges } from './changes.ts';
import { checkUptime, queryMetrics, readHistory } from './history.ts';
import { readLogs } from './logs.ts';
import { changeApp, readFiles } from './propose.ts';
import { find, listIssues, listItems, readItem } from './read.ts';
import { clip, fence, oneLine } from './text.ts';
import { type Hand, Refusal, type Skill } from './types.ts';
import { showWidget } from './widget.ts';

export const skills: Skill<never>[] = [
  listIssues,
  find,
  listItems,
  readItem,
  readLogs,
  readHistory,
  checkUptime,
  listChanges,
  askQuestion,
  queryMetrics,
  readFiles,
  runAction,
  changeApp,
  showWidget,
];
export const offeredTo = (hand: Hand) =>
  skills.filter(
    (skill) => (skill.offered?.(hand) ?? true) && hand.sight.may('status', hand.sight.me.apps?.[0]) === 'allow',
  );
export const describe = (skill: Skill<never>, hand: Hand) =>
  typeof skill.what === 'function' ? skill.what(hand) : skill.what;

export interface Result {
  text: string;
  done: string;
  ok: boolean;
}
const LOST = 'This did not work because of a fault inside the site. Continue without it.';
export async function use(skill: Skill<never>, raw: unknown, hand: Hand): Promise<Result> {
  const input = skill.input.safeParse(raw ?? {});
  if (!input.success) {
    return { text: `Wrong input. ${clip(z.prettifyError(input.error), 600)}`, done: 'Corrected a step', ok: false };
  }
  const { done } = skill.step(input.data, hand);
  try {
    const told = await skill.run(input.data, hand);
    hand.foreign ||= told.foreign ?? false;
    return { text: fence(told.text), done: told.done ?? done, ok: true };
  } catch (error) {
    if (hand.signal.aborted) throw error;
    if (error instanceof Refusal) return { text: fence(error.message), done: oneLine(done, 80), ok: false };
    hand.core.log('assistant').warn('A tool failed', { tool: skill.name, error: messageOf(error) });
    return { text: LOST, done, ok: false };
  }
}
