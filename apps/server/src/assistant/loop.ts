import { refusalOf } from '@labstead/sdk';
import type { ModelMessage, StepResult, ToolSet } from 'ai';
import type { Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import type { Brain, Models } from './models.ts';
import { cached, type Effort, type OpenModel, openModel } from './providers.ts';
import { describe, offeredTo, use } from './tools/index.ts';
import { lightSchema } from './tools/schema.ts';
import { clip } from './tools/text.ts';
import type { Hand, Step } from './tools/types.ts';
import { guessOf, isCounted, spentOf, type UsageBook } from './usage.ts';

export interface Sink {
  text(id: string, delta: string): void;
  drop(id: string): void;
  step(id: string, step: { icon: string; text: string; state: 'busy' | 'done' | 'failed' }): void;
}
export interface Tools {
  models: Models;
  usage: UsageBook;
  open?: OpenModel;
}
export interface Ask extends Tools {
  core: Core;
  brain: Brain;
  hand: Hand;
  instructions: string;
  messages: ModelMessage[];
  talk: string;
  sink: Sink;
  steps: number;
  effort: Effort;
  kept?: (messages: ModelMessage[]) => void;
  only?: string[];
  extra?: (tools: typeof import('ai')) => ToolSet;
}
export interface Answer {
  text: string;
  messages: ModelMessage[];
  calls: { name: string; input: unknown; ok: boolean }[];
}

const MOST_INPUT = 600_000;
const MOST_OUTPUT = 8000;
const KEPT_RESULT = 1600;
const WAIT = { paid: 6 * 60_000, local: 20 * 60_000 };

interface Refused {
  statusCode?: number;
  responseBody?: string;
}

export class Trouble extends Error {}
export function explain(error: unknown, brain: Pick<Brain, 'provider' | 'name'>): string {
  if (error instanceof Trouble || error instanceof Problem) return error.message;
  const last = (error as { lastError?: Refused })?.lastError;
  const { statusCode: status, responseBody = '' } = (last ?? error ?? {}) as Refused;
  const text = `${messageOf(error)} ${responseBody}`;
  const refusal = refusalOf(status, text);
  if (refusal === 'credit') return `The credit at ${brain.provider} is used up.`;
  if (refusal === 'key') return `${brain.provider} refused the key. Check it under Plugins.`;
  if (refusal === 'denied') return `This key may not use ${brain.name}. Check the key or choose another model.`;
  if (refusal === 'busy') return `${brain.provider} received too many questions. Try again in a minute.`;
  if (refusal === 'down') return `${brain.provider} has a problem right now. Try again later.`;
  if (status === 404) return `${brain.provider} does not know the model ${brain.name}. Choose another one.`;
  if (/credit|billing|quota/i.test(text)) return `The credit at ${brain.provider} is used up.`;
  if (/does not support tools|tool (use|calling) (is )?not supported|support tool use/i.test(text)) {
    return `${brain.name} can not use tools. Choose another model.`;
  }
  if (/context|too long|maximum.*tokens/i.test(text) && status === 400)
    return 'This chat is too long. Start a new one.';
  if (/timeout|timed out|aborted/i.test(text)) return `${brain.name} took too long to answer.`;
  if (/fetch failed|ECONN|ENOTFOUND|connect|network|socket/i.test(text))
    return `${brain.provider} could not be reached.`;
  return `${brain.provider} returned an error${status ? ` (status ${status})` : ''}.`;
}

export const compact = (steps: readonly StepResult<ToolSet>[]): ModelMessage[] =>
  steps.flatMap((step): ModelMessage[] => {
    const calls = step.toolCalls.filter((call) => step.toolResults.some((one) => one.toolCallId === call.toolCallId));
    const text = step.text.trim();
    const said: ModelMessage = {
      role: 'assistant',
      content: [
        ...(text && !calls.length ? [{ type: 'text' as const, text }] : []),
        ...calls.map(({ toolCallId, toolName, input }) => ({
          type: 'tool-call' as const,
          toolCallId,
          toolName,
          input,
        })),
      ],
    };
    if (!said.content.length) return [];
    if (!calls.length) return [said];
    return [
      said,
      {
        role: 'tool',
        content: step.toolResults
          .filter((one) => calls.some((call) => call.toolCallId === one.toolCallId))
          .map(({ toolCallId, toolName, output }) => ({
            type: 'tool-result' as const,
            toolCallId,
            toolName,
            output: { type: 'text' as const, value: shorten(String(output)) },
          })),
      },
    ];
  });
const shorten = (text: string) => {
  const end = /\n<\/data [0-9a-f]{8}>$/.exec(text)?.[0] ?? '';
  return text.length <= KEPT_RESULT ? text : clip(text.slice(0, text.length - end.length), KEPT_RESULT) + end;
};

const lengthOf = (value: unknown) => JSON.stringify(value)?.length ?? 0;
const guessSpent = ({ instructions, messages }: Ask, tools: ToolSet, done: readonly StepResult<ToolSet>[]) => {
  const { text = '', reasoningText = '', toolCalls = [] } = done.at(-1) ?? {};
  const offered = Object.values(tools).map(({ description, inputSchema }) => [description, inputSchema]);
  return guessOf(
    instructions.length + lengthOf(messages) + lengthOf(offered) + lengthOf(compact(done.slice(0, -1))),
    text.length + reasoningText.length + lengthOf(toolCalls.map(({ input }) => input)),
  );
};

export async function answer(ask: Ask): Promise<Answer> {
  const { core, brain, hand, sink, usage } = ask;
  const ai = await import('ai');
  (globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;
  const door = ask.models.door(brain.connection);
  if (!door) throw new Trouble(`${brain.provider} is not connected anymore`);
  const ready = await (ask.open ?? openModel)(brain, door, ask.talk, ask.effort);

  const calls: Answer['calls'] = [];
  const shown = (step: Step, text: string, state: 'busy' | 'done' | 'failed') => ({ icon: step.icon, text, state });
  const tools: ToolSet = Object.fromEntries(
    offeredTo(hand)
      .filter((skill) => !ask.only || ask.only.includes(skill.name))
      .map((skill) => [
        skill.name,
        ai.tool({
          description: describe(skill, hand),
          inputSchema: ai.jsonSchema(lightSchema(skill.input)),
          execute: async (input: unknown, { toolCallId }: { toolCallId: string }) => {
            const step = skill.step(input as never, hand);
            sink.step(toolCallId, shown(step, step.busy, 'busy'));
            const result = await use(skill, input, hand);
            calls.push({ name: skill.name, input, ok: result.ok });
            sink.step(toolCallId, shown(step, result.done, result.ok ? 'done' : 'failed'));
            return result.text;
          },
        } as never),
      ]),
  );
  Object.assign(tools, ask.extra?.(ai) ?? {});

  const done: StepResult<ToolSet>[] = [];
  let input = 0;
  const poor = () => usage.left(brain) <= 0 || input > MOST_INPUT;
  const result = ai.streamText({
    model: ready.model,
    instructions: { role: 'system', content: ask.instructions, providerOptions: cached },
    messages: ask.messages,
    tools,
    ...(ready.reasoning === 'provider-default' ? {} : { reasoning: ready.reasoning }),
    providerOptions: ready.options,
    maxOutputTokens: MOST_OUTPUT,
    maxRetries: 2,
    abortSignal: AbortSignal.any([hand.signal, AbortSignal.timeout(brain.local ? WAIT.local : WAIT.paid)]),
    stopWhen: [ai.isStepCount(ask.steps), () => usage.left(brain) <= 0],
    prepareStep: ({ stepNumber }) => (stepNumber >= ask.steps - 1 || poor() ? { toolChoice: 'none' } : {}),
    onStepEnd: (step) => {
      done.push(step as StepResult<ToolSet>);
      const spent = isCounted(step.usage) ? spentOf(step.usage) : guessSpent(ask, tools, done);
      input += spent.input + spent.written + spent.cached;
      usage.add(brain, spent);
      ask.kept?.(compact(done));
    },
    onError: () => {},
  });

  let step = 0;
  let open: string[] = [];
  let text = '';
  let called = false;
  let reason: string = 'stop';
  const empty = () => {
    for (const id of open) sink.drop(id);
    open = [];
    text = '';
  };
  for await (const part of result.stream) {
    switch (part.type) {
      case 'start-step':
        step++;
        open = [];
        text = '';
        called = false;
        break;
      case 'text-delta': {
        const id = `text-${step}-${part.id}`;
        if (!part.text || called) break;
        if (!open.includes(id)) open.push(id);
        text += part.text;
        sink.text(id, part.text);
        break;
      }
      case 'tool-input-start':
      case 'tool-call':
        if (!called) empty();
        called = true;
        break;
      case 'tool-error':
        core.log('assistant').debug('A tool call was not valid', { tool: part.toolName, error: messageOf(part.error) });
        break;
      case 'reset-step':
        empty();
        break;
      case 'finish-step':
        reason = part.finishReason;
        break;
      case 'error':
        throw part.error;
      case 'abort':
        hand.signal.throwIfAborted();
        throw new Trouble(`${brain.name} took too long to answer.`);
    }
  }
  if (reason === 'content-filter') throw new Trouble(`${brain.name} declined to answer this.`);
  if (!text.trim()) {
    if (usage.left(brain) <= 0) throw new Trouble(`The monthly limit of ${brain.provider} is reached`);
    throw new Trouble(reason === 'length' ? 'The answer became too long.' : `${brain.name} gave no answer. Try again.`);
  }
  if (new RegExp(`^\\s*<(tool_call|function|${Object.keys(tools).join('|')})\\b`).test(text)) {
    empty();
    throw new Trouble(`${brain.name} gave no usable answer. Try again.`);
  }
  return { text: text.trim(), messages: compact(done), calls };
}
