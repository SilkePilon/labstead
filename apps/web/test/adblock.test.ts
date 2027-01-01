import { expect, test } from 'vitest';
import { sharpShare } from '../src/widgets/network/use-adblock';

test.each([
  [60, 23_500, 0.3],
  [0, 100, 0],
  [95, 1000, 9.5],
  [240, 1000, 24],
  [5, 0, 0],
])('%i of %i is %f percent', (part, whole, share) => expect(sharpShare(part, whole)).toBe(share));
