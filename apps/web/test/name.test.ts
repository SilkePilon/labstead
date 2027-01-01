import { expect, it } from 'vitest';
import { splitName } from '../src/ui/name';

it('keeps the end of long names without spaces, where they differ', () => {
  expect(splitName('box-office-800-g5-i7')).toEqual(['box-office-800', '-g5-i7']);
  expect(splitName('kubernetesworkernode12')).toEqual(['kubernetesworkern', 'ode12']);
  expect(splitName('nas')).toBeNull();
  expect(splitName('Movies and series')).toBeNull();
  expect(splitName('audiobookshelf.example.com')).toBeNull();
});
