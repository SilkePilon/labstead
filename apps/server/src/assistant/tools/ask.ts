import type { FieldInfo, Json } from '@labstead/sdk';
import { measure, say } from '@labstead/sdk/recipe';
import { z } from 'zod';
import { messageOf } from '../../problem.ts';
import { distance, unitsOf } from './clock.ts';
import { needItem } from './read.ts';
import { inputsOf } from './show.ts';
import { fit, many, oneLine, redact } from './text.ts';
import { type Hand, Refusal, skill } from './types.ts';

const numeric = new Set([
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
]);
const cell = (value: unknown, name: string, field: FieldInfo | undefined, { core }: Hand): string => {
  if (value === undefined || value === null) return '';
  if (field?.type === 'secret') return '[hidden]';
  if (typeof value === 'number' && field) {
    if (field.type === 'time') return distance(value);
    if (numeric.has(field.type)) return say(measure(value, field, name, unitsOf(core.settings.get())));
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return oneLine(redact(field?.states?.[text]?.label ?? field?.choices?.[text] ?? text), 200).replaceAll('|', '/');
};
export function writeAnswer(answer: Json, output: Record<string, FieldInfo>, hand: Hand) {
  const fields = Object.entries(output).filter(([, field]) => !field.hidden && field.type !== 'secret');
  if (!Array.isArray(answer)) {
    const one = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : { answer };
    const names = fields.length ? fields : Object.keys(one).map((key) => [key, undefined] as const);
    return {
      count: 1,
      ...fit(names.map(([key, field]) => `${key}: ${cell(one[key], key, field, hand) || 'unknown'}`)),
    };
  }
  const rows = answer.slice(0, 60).map((row) => {
    const one = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
    return fields.map(([key, field]) => cell(one[key], key, field, hand)).join(' | ');
  });
  const { text, cut } = fit(rows);
  return {
    count: answer.length,
    text: `${fields.map(([key]) => key).join(' | ')}\n${text}`,
    cut: cut + Math.max(0, answer.length - 60),
  };
}

export const askQuestion = skill({
  name: 'ask_question',
  title: 'Ask a plugin',
  what: 'Asks a connected plugin one of its questions, for details that no item has. The known questions are in the instructions, find searches in them.',
  input: z.object({
    question: z.string().max(160).describe('Id of the question, such as plugin.question'),
    kind: z.string().max(80).optional(),
    id: z.string().max(300).optional().describe('The item, when the question is about one'),
    input: z.record(z.string(), z.unknown()).optional(),
  }),
  offered: ({ sight }) => sight.queries().length > 0,
  step: ({ question }, { sight }) => {
    const known = sight.queries().find((one) => one.call === question);
    const name = known ? (sight.entries().find((entry) => entry.id === known.plugin)?.name ?? known.plugin) : 'plugin';
    return { icon: 'search', busy: `Asking ${name}…`, done: `Asked ${name}` };
  },
  async run({ question, kind, id, input = {} }, hand) {
    const { core, sight, who } = hand;
    const known = sight.queries();
    const one = known.find((entry) => entry.call === question) ?? known.find((entry) => entry.id === question);
    if (!one) {
      throw new Refusal(
        `There is no question "${oneLine(question, 60)}". Questions: ${known
          .slice(0, 30)
          .map((entry) => entry.call)
          .join(', ')}`,
      );
    }
    if (one.on && !id) throw new Refusal(`${one.call} needs the id of a ${one.on}`);
    if (!one.on && sight.me.apps !== null) throw new Refusal('This account only sees selected apps');
    const item = one.on ? needItem(sight, kind ?? one.on, id!) : undefined;
    const wrong = Object.entries(one.input ?? {}).find(
      ([name, field]) => !field.optional && field.default === undefined && input[name] === undefined,
    );
    if (wrong) throw new Refusal(`${one.call} needs input ${inputsOf(one.input)}`);
    let answer: Json;
    try {
      answer = await core.tasks.ask(
        { question: one.call, input, ...(item ? { kind: item.kind, id: item.id } : {}) },
        who,
      );
    } catch (error) {
      throw new Refusal(`The question failed: ${oneLine(messageOf(error), 300)}`);
    }
    const { text, cut, count } = writeAnswer(answer, one.output, hand);
    if (!count) return { text: 'The answer is empty.', done: 'Got an empty answer' };
    return { text: `${text}${cut ? `\n${many(cut, 'row')} not shown` : ''}`, foreign: true };
  },
});
