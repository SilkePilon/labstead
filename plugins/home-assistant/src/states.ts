import type { Change, State } from './shapes.ts';

export const changed = (state: State, { '+': more, '-': less }: Change): State => {
  const attributes = { ...state.a, ...more?.a };
  for (const name of less?.a ?? []) delete attributes[name];
  return { s: more?.s ?? state.s, a: attributes, lc: more?.lc ?? state.lc, lu: more?.lu ?? more?.lc ?? state.lu };
};

export const isGone = ({ s }: State) => s === 'unavailable';
export const isKnown = ({ s }: State) => s !== 'unavailable' && s !== 'unknown';
export const numberOf = (text: unknown): number | undefined => {
  if (typeof text !== 'number' && (typeof text !== 'string' || text.trim() === '')) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};
export const amountOf = (state: State) => (isKnown(state) ? numberOf(state.s) : undefined);
export const timeOf = (text: unknown): number | undefined => {
  const time = typeof text === 'string' ? Date.parse(text) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
};
export const changedAt = ({ lc }: State) => (lc === undefined ? undefined : Math.round(lc * 1000));
