import { expect, it } from 'vitest';
import { cheapestOf, isLight, type Known, modelsOf } from '../offer.ts';

const known: Known = {
  at: '2027-01-01',
  models: {
    'big-3': { name: 'Big 3', since: '2026-12-01', price: [2, 10, 0.2] },
    'big-2': { name: 'Big 2', since: '2026-11-01', price: [2, 9] },
    'big-3-highspeed': { name: 'Big 3 Highspeed', since: '2026-12-01', price: [4, 20] },
    'dear-3': { name: 'Dear 3', since: '2026-12-01', price: [10, 50] },
    'big-1': { name: 'Big 1', since: '2026-01-01', price: [3, 12] },
    'big-3-flash': { name: 'Big 3 Flash', since: '2026-12-20', price: [0.1, 0.5] },
    'gone-1': { name: 'Gone 1', since: '2025-01-01', old: true },
  },
  without: ['plain-1'],
};
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

it('puts a strong and recent model at a fair price first, small ones last', () => {
  const offers = [...Object.keys(known.models), 'plain-1', 'some-embedding'].map((id) => ({ id }));
  const list = modelsOf(offers, { known });
  expect(ids(list)).toEqual(['big-3', 'big-2', 'dear-3', 'big-1', 'big-3-highspeed', 'big-3-flash']);
  expect(list.at(-1)).toMatchObject({ for: 'fast' });
  expect(cheapestOf(list)?.id).toBe('big-3-flash');
});
it('follows new models that the table does not know, without inventing a price', () => {
  const later = Date.parse('2027-06-01');
  const list = modelsOf([{ id: 'big-3' }, { id: 'big-5', since: later }, { id: 'big-4', since: later - 1e9 }], {
    known,
  });
  expect(ids(list)).toEqual(['big-5', 'big-4', 'big-3']);
  expect(list[0]).toEqual({ id: 'big-5', name: 'big-5', for: 'chat' });
});
it('marks prices of the table as an estimate and keeps the ones of the service', () => {
  const exact = { input: 1, output: 2 };
  const [first, second] = modelsOf([{ id: 'big-3' }, { id: 'big-2', price: exact }], { known });
  expect(first!.price).toEqual({ input: 2, output: 10, cached: 0.2, estimate: true });
  expect(second!.price).toEqual(exact);
});
it('knows small models by name and size', () => {
  for (const id of ['qwen3.5-9b', 'gpt-6-luna', 'glm-5.3-flash', 'gemma-4-e2b', 'x/qwen4-35b-a3b'])
    expect(isLight(id)).toBe(true);
  for (const id of ['gpt-oss-120b', 'grok-4.7', 'kimi-k3.1-pro', 'nemotron-3-ultra-550b-a55b'])
    expect(isLight(id)).toBe(false);
});
