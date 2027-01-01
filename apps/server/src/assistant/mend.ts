import type { UpdateFile } from '@labstead/protocol';
import type { ToolSet } from 'ai';
import { z } from 'zod';
import type { ChangeOrder, Core, Who } from '../core.ts';
import { HIDDEN, hideSecrets, restoreSecrets } from '../git/hide.ts';
import { messageOf, Problem } from '../problem.ts';
import { answer, explain, type Tools } from './loop.ts';
import { mendPrompt } from './prompt.ts';
import { createSight } from './tools/sight.ts';
import { clip, fence, oneLine, replaceOnce } from './tools/text.ts';
import type { Hand } from './tools/types.ts';

export interface Repair {
  prompt: string;
  files: UpdateFile[];
  app?: string;
  who: Who;
  signal?: AbortSignal;
  step(text: string): void;
}
const STEPS = 24;
const MOST_CHECKS = 4;
const MOST_FILE = 60_000;
const LONGEST = 15 * 60_000;
const looks = ['read_item', 'read_files', 'read_logs', 'list_changes'];

export const createMender = (core: Core, tools: Tools) => {
  const { models, usage } = tools;
  return async ({ prompt, files, app, who, signal, step }: Repair): Promise<{ files: UpdateFile[]; note: string }> => {
    if (!files.length)
      throw new Problem(409, 'files', 'The files of this update are not known, so nothing can be fixed');
    if (files.some(({ after }) => after.length > MOST_FILE))
      throw new Problem(409, 'size', 'The files of this update are too long for the assistant');
    const brain = await models.pick();
    usage.check(brain);
    const me = core.access.through('chat', who.me);
    const now = new Map(files.map((file) => [file.path, hideSecrets(file.after).text]));
    const first = new Map(now);
    const stop = signal ?? AbortSignal.timeout(LONGEST);
    let checks = 0;
    let passed = '';
    let reason = '';

    const done = () =>
      files.map((file): UpdateFile => {
        const { text, lost } = restoreSecrets(now.get(file.path)!, file.after);
        if (lost.length) throw new Problem(422, 'hidden', `The hidden value of ${lost[0]} was moved or changed`);
        return { ...file, after: text };
      });
    const state = () => JSON.stringify([...now]);
    const check = async (): Promise<string[]> => {
      try {
        const order: ChangeOrder = { title: 'Check a fix', type: 'update', files: done(), ...(app ? { app } : {}) };
        const { faults } = await core.changes.plan(order, who.me);
        return faults.map(({ path, line, text }) => `${path}${line ? ` line ${line}` : ''}: ${oneLine(text, 300)}`);
      } catch (error) {
        return [oneLine(messageOf(error), 400)];
      }
    };
    const extra = (ai: typeof import('ai')): ToolSet => ({
      edit_file: ai.tool({
        description:
          'Replaces exact text in one of the files of this update. The text has to occur once. Nothing is installed by this.',
        inputSchema: z.object({
          path: z.string().max(400),
          find: z.string().min(1).max(8000),
          replace: z.string().max(8000),
        }),
        async execute({ path, find, replace }) {
          const text = now.get(path);
          if (text === undefined) return `Only these files can change: ${[...now.keys()].join(', ')}`;
          if (find.split(HIDDEN).length !== replace.split(HIDDEN).length)
            return 'Hidden values have to stay as they are. Nothing was changed.';
          step(`Changing ${path.split('/').at(-1)}…`);
          const next = replaceOnce(text, find, replace);
          if ('count' in next)
            return `The text occurs ${next.count} times in ${path}, it has to occur once. Nothing was changed.`;
          now.set(path, next.text);
          return 'Changed.';
        },
      }),
      no_fix: ai.tool({
        description: 'Ends without a change, when these files can not solve it or data has to be moved.',
        inputSchema: z.object({
          why: z.string().max(400).describe('The reason for the user, one or two short sentences'),
        }),
        async execute({ why }) {
          reason = oneLine(why, 300);
          return 'Noted. Write the same reason as the answer.';
        },
      }),
      check_files: ai.tool({
        description: 'Checks the changed files. Call it after the last edit.',
        inputSchema: z.object({}),
        async execute() {
          if (++checks > MOST_CHECKS) return 'Stop trying and say what does not work.';
          step('Checking the files…');
          const faults = await check();
          if (faults.length) return fence(`Not accepted:\n${faults.join('\n')}`);
          passed = state();
          return 'Accepted.';
        },
      }),
    });
    const sight = createSight(core, me);
    const sees = (id: string) => sight.pick('app', id) !== undefined;
    const hand: Hand = {
      core,
      who: { ...who, me },
      acts: who,
      sight,
      signal: stop,
      from: 'report',
      asked: '',
      widgets: [],
      foreign: true,
      show() {},
    };
    const shown = [...now].map(([path, text]) => `File ${path}:\n${text}`).join('\n\n');
    let text: string;
    try {
      const result = await answer({
        core,
        ...tools,
        brain,
        hand,
        instructions: mendPrompt(),
        messages: [
          { role: 'user', content: fence(`${app ? `App: ${app}\n` : ''}${hideSecrets(prompt).text}\n\n${shown}`) },
        ],
        talk: 'update',
        sink: { text() {}, drop() {}, step: (_, { text, state }) => state === 'busy' && step(text) },
        steps: STEPS,
        effort: 'medium',
        only: app && sees(app) ? looks : [],
        extra,
      });
      text = result.text;
      usage.add(brain, { input: 0, cached: 0, written: 0, output: 0 }, 1);
    } catch (error) {
      if (stop.aborted) throw error;
      throw new Problem(502, 'model', explain(error, brain));
    }
    if ([...now].every(([path, after]) => first.get(path) === after))
      throw new Problem(409, 'nothing', reason ? `Nothing was changed. ${reason}` : 'No fix was found');
    if (passed !== state()) {
      const [fault] = await check();
      if (fault) throw new Problem(409, 'check', `The fix does not pass the check. ${fault}`);
    }
    return { files: done().filter(({ before, after }) => before !== after), note: clip(text, 1200) };
  };
};
