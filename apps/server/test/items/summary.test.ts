import { expect, it } from 'vitest';
import { createLab } from './lab.ts';

it('only waits for data that a working connection is going to give', () => {
  const lab = createLab();
  const stateOf = (kind: string) =>
    (lab.pages.get('kinds')!({}) as { id: string; state: string }[]).find(({ id }) => id === kind)?.state;
  lab.plugin('forge', { provides: ['build'] });
  expect(stateOf('build')).toBe('none');
  lab.connect('forge-1', { state: 'connecting' });
  expect(stateOf('build')).toBe('waiting');
  lab.connect('forge-1', { state: 'refused' });
  expect(stateOf('build')).toBe('ready');
  lab.connect('forge-1');
  lab.give('forge-1', { build: [] });
  expect(stateOf('build')).toBe('ready');
});
