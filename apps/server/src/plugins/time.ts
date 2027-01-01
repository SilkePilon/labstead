import { milliseconds } from '@labstead/sdk/runtime';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const readEvery = (text: string, fallback = MINUTE) => {
  try {
    return Math.max(SECOND, milliseconds(text));
  } catch {
    return fallback;
  }
};
export const hashOf = (text: string) => {
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619);
  return hash >>> 0;
};
