import { afterEach, expect, it, vi } from 'vitest';
import { answerOf, load, renew } from '../src/live/answers';

afterEach(() => vi.unstubAllGlobals());

it('shares a question, but asks again when newer data is needed', async () => {
  const answers: ((value: unknown) => void)[] = [];
  vi.stubGlobal('fetch', () => new Promise((done) => answers.push((value) => done(Response.json(value)))));
  const key = 'apps.setup one';
  const first = load(key, 'apps.setup', { id: 'one' });
  expect(load(key, 'apps.setup', { id: 'one' })).toBe(first);
  const second = Promise.all([renew(key, 'apps.setup', { id: 'one' }), renew(key, 'apps.setup', { id: 'one' })]);
  expect(answers).toHaveLength(1);
  answers[0]!('old');
  await first;
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[1]!('new');
  await second;
  expect(answers).toHaveLength(2);
  expect(answerOf(key)).toMatchObject({ state: 'ready', data: 'new' });
});
