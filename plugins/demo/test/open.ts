import { openPlugin } from '@labstead/kit/test';

const folder = new URL('..', import.meta.url);
export const open = (home: 'home' | 'cluster', keep = {}) =>
  openPlugin(folder, { fields: { home }, settings: { speed: 100 }, keep });
export const byId = (list: { id: string }[] | undefined, id: string): any => list?.find((one) => one.id === id);
