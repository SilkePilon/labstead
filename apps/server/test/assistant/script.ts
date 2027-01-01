import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { OpenModel } from '../../src/assistant/providers.ts';

export interface Move {
  text?: string | string[];
  calls?: { name: string; input: unknown }[];
  reason?: 'stop' | 'length' | 'content-filter';
  fail?: Error;
  wait?: Promise<unknown>;
  tokens?: { input?: number; cached?: number; output?: number };
}
type Chunk = Record<string, unknown>;

export const scripted = (moves: (Move | ((prompt: string) => Move))[]) => {
  let at = 0;
  let count = 0;
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompts.push(options);
      const next = moves[Math.min(at++, moves.length - 1)]!;
      const move = typeof next === 'function' ? next(JSON.stringify(options.prompt)) : next;
      if (move.fail) throw move.fail;
      const calls = options.toolChoice?.type === 'none' ? [] : (move.calls ?? []);
      const words = [move.text ?? []].flat();
      const chunks: Chunk[] = [
        { type: 'stream-start', warnings: [] },
        ...(words.length
          ? [
              { type: 'text-start', id: 't' },
              ...words.map((delta) => ({ type: 'text-delta', id: 't', delta })),
              { type: 'text-end', id: 't' },
            ]
          : []),
        ...calls.map(({ name, input }) => ({
          type: 'tool-call',
          toolCallId: `call-${++count}`,
          toolName: name,
          input: JSON.stringify(input),
        })),
        {
          type: 'finish',
          finishReason: { unified: move.reason ?? (calls.length ? 'tool-calls' : 'stop'), raw: undefined },
          usage: {
            inputTokens: {
              total: (move.tokens?.input ?? 100) + (move.tokens?.cached ?? 0),
              noCache: move.tokens?.input ?? 100,
              cacheRead: move.tokens?.cached ?? 0,
              cacheWrite: 0,
            },
            outputTokens: { total: move.tokens?.output ?? 20, text: move.tokens?.output ?? 20, reasoning: 0 },
          },
        },
      ];
      if (!move.wait)
        return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null, initialDelayInMs: null }) as never };
      const { wait } = move;
      const stream = new ReadableStream({
        async start(controller) {
          options.abortSignal?.addEventListener('abort', () => controller.error(options.abortSignal!.reason), {
            once: true,
          });
          for (const chunk of chunks.slice(0, 3)) controller.enqueue(chunk);
          await wait;
          if (options.abortSignal?.aborted) return;
          for (const chunk of chunks.slice(3)) controller.enqueue(chunk);
          controller.close();
        },
      });
      return { stream: stream as never };
    },
  });
  const open: OpenModel = async () => ({ model, options: {}, reasoning: 'provider-default' });
  return {
    open,
    model,
    prompts: prompts as { prompt: { role: string; content: unknown }[]; tools?: { name: string }[] }[],
    used: () => at,
  };
};
