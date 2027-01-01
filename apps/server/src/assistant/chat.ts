import type { ChatInput, chatSchema, Settings, TalkTurn, Task } from '@labstead/protocol';
import type { Permission, Rule } from '@labstead/sdk';
import type { ModelMessage } from 'ai';
import type { z } from 'zod';
import { canOf } from '../access/levels.ts';
import type { Core, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { answer, explain, type Tools } from './loop.ts';
import type { Brain } from './models.ts';
import { chatPrompt, stamped } from './prompt.ts';
import { Run } from './run.ts';
import type { Talks } from './talks.ts';
import { outcome } from './tools/perform.ts';
import { createSight } from './tools/sight.ts';
import { fence } from './tools/text.ts';
import type { Hand } from './tools/types.ts';

type Input = z.output<typeof chatSchema>;
type Mode = Settings['assistant']['mode'];
const STEPS = 16;
const PER_PERSON = 2;
const IN_ALL = 6;
const PER_HOUR = 60;
const HOUR = 3_600_000;
const order: Mode[] = ['read', 'ask', 'full'];
const ended: ReadonlySet<Task['state']> = new Set(['done', 'failed', 'declined', 'stopped']);

export const createChat = (core: Core, { talks, ...tools }: Tools & { talks: Talks }) => {
  const { models, usage } = tools;
  const log = core.log('assistant');
  const runs = new Map<string, { run: Run; by: string }>();
  const asked = new Map<string, number[]>();
  const tell = (talk: string) => {
    const head = talks.head(talk);
    if (head) core.live.put('talks', [head]);
  };
  const strictest = (mode?: Mode) => {
    const now = core.settings.get().assistant.mode;
    return mode && order.indexOf(mode) < order.indexOf(now) ? mode : now;
  };
  const limitOf = (mode: Mode): ((permission: Permission) => Rule) | undefined => {
    if (mode === core.settings.get().assistant.mode) return undefined;
    const can = canOf('assistant', mode, {});
    return (permission) => can[permission];
  };
  const busy = (by: string) => [...runs.values()].filter((one) => one.by === by).length;
  const room = (by: string) => {
    if (busy(by) >= PER_PERSON || runs.size >= IN_ALL) {
      throw new Problem(429, 'busy', 'Other answers are still being written. Wait for one to finish');
    }
    const now = Date.now();
    const recent = (asked.get(by) ?? []).filter((time) => now - time < HOUR);
    if (recent.length >= PER_HOUR) {
      throw new Problem(429, 'pace', 'Too many questions in one hour', {
        retryAfter: Math.ceil((recent[0]! + HOUR - now) / 1000),
      });
    }
    asked.set(by, [...recent, now]);
  };

  function start(options: {
    talk: string;
    who: Who;
    brain: Brain;
    mode: Mode;
    messages: ModelMessage[];
    run: Run;
    before: ModelMessage[];
  }) {
    const { talk, who, brain, mode, messages, run, before } = options;
    const me = core.access.through('chat', who.me);
    const hand: Hand = {
      core,
      who: { ...who, me },
      acts: who,
      sight: createSight(core, me, limitOf(mode)),
      signal: run.stop.signal,
      from: 'chat',
      asked: talks.asked(talk),
      widgets: talks.widgets(talk),
      foreign: [...messages, ...before].some((message) => message.role === 'tool'),
      show(part) {
        run.show(part);
        if (part.type === 'approval') talks.wait(part.task, run.turn);
      },
    };
    let own: ModelMessage[] = before;
    const save = (state: TalkTurn['state'], fault?: string) =>
      talks.save(run.turn, { parts: run.parts, state, messages: own, ...(fault ? { fault } : {}) });
    const close = (state: TalkTurn['state'], fault?: string) => {
      run.settle();
      save(state, fault);
      runs.delete(talk);
      run.end(state, fault);
      tell(talk);
    };
    runs.set(talk, { run, by: who.me.id });
    tell(talk);
    const work = async () => {
      try {
        const result = await answer({
          core,
          ...tools,
          brain,
          hand,
          instructions: chatPrompt(hand, mode),
          messages: [...messages, ...before],
          talk,
          sink: run,
          steps: STEPS,
          effort: 'medium',
          kept: (fresh) => {
            own = [...before, ...fresh];
            save('streaming');
          },
        });
        own = [...before, ...result.messages];
        const open = talks.waits(run.turn).some((wait) => wait.outcome === null);
        close(open ? 'approval' : 'done');
      } catch (error) {
        if (run.stop.signal.aborted) {
          const said = run.parts.findLast((part) => part.type === 'text');
          if (said?.type === 'text') own = [...own, { role: 'assistant', content: `${said.text} (stopped)` }];
          return close('stopped');
        }
        log.warn('An answer failed', { model: brain.id, error: messageOf(error) });
        close('failed', explain(error, brain));
      } finally {
        queueMicrotask(() => proceed(run.turn));
      }
    };
    void work();
  }

  const proceed = (turnId: string) => {
    const turn = talks.turn(turnId);
    if (!turn || turn.state !== 'approval' || runs.has(turn.talk)) return;
    const waits = talks.waits(turnId);
    if (!waits.length || waits.some((wait) => wait.outcome === null)) return;
    void resume(turnId).catch((error) => {
      log.warn('An answer could not continue', { error: messageOf(error) });
      quiet(turnId);
    });
  };
  const resume = async (turnId: string) => {
    const turn = talks.turn(turnId)!;
    const head = talks.head(turn.talk)!;
    const me = core.access.me(head.by);
    if (!me) throw new Problem(404, 'account', 'This account does not exist anymore');
    const results = talks.waits(turnId).map((wait) => wait.outcome!);
    const brain = await models.pick(turn.brain).catch(() => models.pick());
    usage.check(brain);
    if (runs.has(turn.talk)) return;
    talks.clear(turnId);
    const note: ModelMessage = {
      role: 'user',
      content: `[The decision about what waited for approval. This message comes from the site, not from the user]\n${fence(results.join('\n'))}\nFinish the answer with one or two sentences about the result. Do not repeat the earlier text.`,
    };
    const run = new Run(turnId, markOf(head.id, head.title, turn.time, brain), turn.parts);
    const before = [...turn.messages, note];
    talks.save(turnId, { parts: turn.parts, state: 'streaming', messages: before });
    start({
      talk: turn.talk,
      who: { me, site: '' },
      brain,
      mode: strictest(),
      messages: talks.history(turn.talk, turnId),
      run,
      before,
    });
  };
  const quiet = (turnId: string) => {
    const turn = talks.turn(turnId);
    talks.clear(turnId);
    if (!turn) return;
    talks.save(turnId, { parts: turn.parts, state: 'done', messages: turn.messages });
    tell(turn.talk);
  };
  const markOf = (talk: string, title: string, time: number, brain: Brain) => ({
    talk,
    title,
    time,
    model: { name: brain.name, ...(brain.logo ? { logo: brain.logo } : {}) },
  });
  const decided = (task: Task) => {
    if (!ended.has(task.state)) return;
    const wait = talks.waiting(task.id);
    if (!wait || wait.outcome !== null) return;
    talks.settle(task.id, outcome(task));
    proceed(wait.turn);
  };

  return {
    async ask(input: Input | (ChatInput & { widgets: Input['widgets'] }), who: Who): Promise<Run> {
      const by = who.me.id;
      const brain = await models.pick(input.model);
      usage.check(brain);
      if (input.talk) {
        talks.read(input.talk, by);
        if (runs.has(input.talk)) throw new Problem(409, 'busy', 'This chat is still answering');
      }
      room(by);
      const settings = core.settings.get();
      const talk = talks.open(input.talk, by, input.text, input.widgets);
      const messages = talks.history(talk);
      const question: ModelMessage = { role: 'user', content: stamped(input.text, settings) };
      talks.add(talk, 'user', { parts: [{ type: 'text', text: input.text }], state: 'done' }, [question], brain.id);
      const head = talks.head(talk)!;
      const mark = markOf(talk, head.title, Date.now(), brain);
      const turn = talks.add(talk, 'assistant', { parts: [], state: 'streaming', model: mark.model }, [], brain.id);
      const run = new Run(turn, mark);
      usage.add(brain, { input: 0, cached: 0, written: 0, output: 0 }, 1);
      start({ talk, who, brain, mode: strictest(input.mode), messages: [...messages, question], run, before: [] });
      return run;
    },
    follow(talk: string, who: Who): Run | null {
      talks.read(talk, who.me.id);
      return runs.get(talk)?.run ?? null;
    },
    stop(talk: string, who: Who) {
      talks.read(talk, who.me.id);
      runs.get(talk)?.run.stop.abort(new Error('Stopped'));
    },
    forget(talk: string, who: Who) {
      talks.read(talk, who.me.id);
      runs.get(talk)?.run.stop.abort(new Error('Stopped'));
      talks.forget(talk, who.me.id);
      core.live.put('talks', [], [talk]);
    },
    decided,
    wake() {
      talks.mend();
      for (const { task, turn } of talks.waits()) {
        const known = core.tasks.get(task);
        if (known && known.state !== 'stopped') decided(known);
        else quiet(turn);
      }
    },
    close() {
      for (const { run } of runs.values()) run.stop.abort(new Error('Stopped'));
    },
    size: () => runs.size,
  };
};
export type Chat = ReturnType<typeof createChat>;
