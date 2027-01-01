import type { Usage } from '@labstead/protocol';
import type { LanguageModelUsage } from 'ai';
import type { Core } from '../core.ts';
import { Problem } from '../problem.ts';
import type { Brain, Price } from './models.ts';

const assumed: Price = { input: 5, output: 25 };
export interface Spent {
  input: number;
  cached: number;
  written: number;
  output: number;
  guessed?: boolean;
}
const CHARACTERS = 3;
export const guessOf = (sent: number, received: number): Spent => ({
  input: Math.ceil(sent / CHARACTERS),
  cached: 0,
  written: 0,
  output: Math.ceil(received / CHARACTERS),
  guessed: true,
});
export const isCounted = (usage: LanguageModelUsage) => Boolean(usage.inputTokens || usage.outputTokens);
export const spentOf = (usage: LanguageModelUsage): Spent => {
  const cached = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const written = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const all = usage.inputTokens ?? 0;
  return { input: Math.max(0, all - cached - written), cached, written, output: usage.outputTokens ?? 0 };
};
export const costOf = (brain: Pick<Brain, 'price' | 'paid'>, spent: Spent) => {
  if (!brain.paid && !brain.price) return 0;
  const { input, output, cached = input * 0.1 } = brain.price ?? assumed;
  return (spent.input * input + spent.written * input * 1.25 + spent.cached * cached + spent.output * output) / 1e6;
};
const monthOf = (time: number) => new Date(time).toISOString().slice(0, 7);

export const createUsage = (core: Core) => {
  const spentBy = (month: string, connection?: string) =>
    core.db.get<{ cost: number | null }>(
      `SELECT sum(cost) AS cost FROM assistant_usage WHERE month = ?${connection ? ' AND connection = ?' : ''}`,
      ...(connection ? [month, connection] : [month]),
    )?.cost ?? 0;
  const left = (brain: Brain, now = Date.now()) => {
    if (!brain.paid) return Number.POSITIVE_INFINITY;
    const month = monthOf(now);
    const { budget } = core.settings.get().assistant;
    const plugin = core.plugins.connection(brain.connection)?.plugin;
    const limit = plugin ? core.plugins.state(plugin)?.settings.limit : undefined;
    const rooms = [
      budget === null ? Number.POSITIVE_INFINITY : budget - spentBy(month),
      typeof limit === 'number' && limit > 0 ? limit - spentBy(month, brain.connection) : Number.POSITIVE_INFINITY,
    ];
    return Math.min(...rooms);
  };
  return {
    left,
    check(brain: Brain) {
      if (left(brain) <= 0) throw new Problem(429, 'budget', `The monthly limit of ${brain.provider} is reached`);
    },
    add(brain: Brain, spent: Spent, answers = 0, now = Date.now()) {
      core.db.run(
        `INSERT INTO assistant_usage (month, connection, model, answers, input, cached, output, cost, exact) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (month, connection, model) DO UPDATE SET answers = answers + excluded.answers, input = input + excluded.input,
           cached = cached + excluded.cached, output = output + excluded.output, cost = cost + excluded.cost, exact = min(exact, excluded.exact)`,
        monthOf(now),
        brain.connection,
        brain.model,
        answers,
        spent.input + spent.written,
        spent.cached,
        spent.output,
        costOf(brain, spent),
        Number(!brain.paid || (Boolean(brain.price) && !brain.price?.estimate && !spent.guessed)),
      );
    },
    month(now = Date.now()): Usage {
      const month = monthOf(now);
      const row = core.db.get<Record<'answers' | 'input' | 'cached' | 'output' | 'cost' | 'exact', number | null>>(
        'SELECT sum(answers) AS answers, sum(input) AS input, sum(cached) AS cached, sum(output) AS output, sum(cost) AS cost, min(exact) AS exact FROM assistant_usage WHERE month = ?',
        month,
      );
      return {
        since: Date.parse(`${month}-01T00:00:00Z`),
        answers: row?.answers ?? 0,
        input: row?.input ?? 0,
        cached: row?.cached ?? 0,
        output: row?.output ?? 0,
        cost: row?.cost ?? 0,
        exact: row?.exact !== 0,
        budget: core.settings.get().assistant.budget,
      };
    },
  };
};
export type UsageBook = ReturnType<typeof createUsage>;
