import { readFileSync } from 'node:fs';
import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, it } from 'vitest';

interface Refused {
  status: number;
  body: object;
}
const refused = JSON.parse(readFileSync(new URL('refused/2027-01-01.json', import.meta.url), 'utf8')) as Record<
  string,
  { list?: Refused; chat?: Refused }
>;
export interface Case {
  id: string;
  name: string;
  list: string;
  chat: string;
  models: unknown;
  fields?: Record<string, string>;
  more?: Answers;
  offered: string[];
  asked: string;
  prices?: Record<string, object | undefined>;
  empty?: unknown;
}
const standard = { data: [] };
export const saved = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));
export const rows = (...ids: string[]) => ({
  object: 'list',
  data: ids.map((id) => ({ id, object: 'model', created: 0 })),
});

export const checkService = (one: Case) =>
  describe(one.name, () => {
    const open = (answers: Answers = {}) =>
      openPlugin(new URL(`../../${one.id}/`, import.meta.url), {
        fields: { key: 'made-up-key', ...one.fields },
        answers: { [`GET ${one.list}`]: one.models, [`POST ${one.chat}`]: {}, ...one.more, ...answers },
      });
    const fails = async (answers: Answers) => {
      await using plugin = await open(answers);
      return await plugin.test().then(
        () => expect.unreachable('The test should fail'),
        (error: Error & { code?: string }) => error,
      );
    };

    it('offers models that can use tools, the best one first', async () => {
      await using plugin = await open();
      const offered = (await plugin.call('assistant.list')) as { id: string; price?: object }[];
      expect(offered.map(({ id }) => id)).toEqual(one.offered);
      for (const [id, price] of Object.entries(one.prices ?? {}))
        expect(offered.find((model) => model.id === id)?.price).toEqual(price);
    });
    it('asks the cheapest model one short question', async () => {
      await using plugin = await open();
      const { length } = one.offered;
      expect(await plugin.test()).toMatchObject({ about: `${length} ${length === 1 ? 'model' : 'models'}` });
      expect(plugin.changes).toHaveLength(1);
      expect(plugin.changes[0]!.body).toMatchObject({ model: one.asked });
    });
    it('says what is wrong in clear words', async () => {
      const { list, chat } = refused[one.id] ?? {};
      if (list)
        expect(await fails({ [`GET ${one.list}`]: reply(list.status, list.body) })).toMatchObject({ code: 'login' });
      if (chat?.status === 401 || chat?.status === 400)
        expect(await fails({ [`POST ${one.chat}`]: reply(chat.status, chat.body) })).toMatchObject({ code: 'login' });
      const say = async (status: number, message: string) =>
        (await fails({ [`POST ${one.chat}`]: reply(status, { error: { message } }) })).message;
      expect(await say(402, 'Insufficient Balance')).toContain(`The credit at ${one.name} is used up`);
      expect(await say(429, 'Rate limit reached for requests')).toContain('too many questions');
      expect(await say(403, 'Forbidden')).toContain('does not allow this key');
      expect(await say(503, 'Overloaded')).toContain('has a problem right now');
      expect((await fails({ [`GET ${one.list}`]: one.empty ?? standard })).message).toContain('no access to a model');
    });
  });
