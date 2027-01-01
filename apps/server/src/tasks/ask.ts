import type { FieldInfo, Json } from '@labstead/sdk';
import type { Core, Tasks } from '../core.ts';
import { cleanValue } from '../items/clean.ts';
import { readEvery } from '../plugins/time.ts';
import { Problem } from '../problem.ts';
import { cleanInput } from './input.ts';
import type { Finder } from './source.ts';

const MOST_KEPT = 300;
const ANSWER_MS = 30_000;

interface Kept {
  until: number;
  answer: Promise<Json>;
}

export const createAsk = (core: Core, finder: Finder): Tasks['ask'] => {
  const kept = new Map<string, Kept>();

  const clean = (answer: Json, fields: Record<string, FieldInfo>, list: boolean): Json => {
    const rows = cleanValue(list ? answer : [answer], { type: 'rows', fields }, '', () => {}) as Json[];
    return list ? rows : (rows[0] ?? null);
  };

  return async ({ question, kind, id, input: given }, { me }) => {
    const { plugin, connection, entry, item } = finder.question(question, { kind, id }, me);
    if (core.access.rule(me, 'status') !== 'allow')
      throw new Problem(403, 'blocked', `${me.name} is not allowed to see this`);
    const fields = entry.input ?? {};
    const input = finder.localInput(fields, cleanInput(fields, given), connection, me);
    const key = JSON.stringify([connection, entry.id, item?.kind, item?.id, input]);
    const now = Date.now();
    const known = kept.get(key);
    if (known && known.until > now) return known.answer;

    const cache = core.plugins.loaded(plugin.id)?.plugin.questions?.[entry.id]?.cache;
    const args = { ...(item ? { item } : {}), input } as unknown as Json;
    const answer = core.plugins
      .call<Json>(connection, ['questions', entry.id, 'run'], args, { me }, { timeoutMs: ANSWER_MS })
      .then((value) => clean(value, entry.output, entry.list));
    const one: Kept = { until: Number.POSITIVE_INFINITY, answer };
    kept.delete(key);
    kept.set(key, one);
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
    answer.then(
      () => {
        if (cache === undefined) kept.delete(key);
        else one.until = Date.now() + readEvery(cache);
      },
      () => {
        if (kept.get(key) === one) kept.delete(key);
      },
    );
    return answer;
  };
};
