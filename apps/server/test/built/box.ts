import { equal } from 'node:assert/strict';
import { createBoxes } from '@labstead/sandbox';

export const box = async () => {
  const boxes = createBoxes({ onHostCall: async ({ name }) => `host ${name}`, onLog: () => {} });
  try {
    const one = await boxes.open({ plugin: 'check', code: 'export default { ask: () => __host("hello", []) };' });
    equal(await one.call(['ask'], []), 'host hello');
  } finally {
    await boxes.close();
  }
};
