import { at } from '../live/base';
import { signal } from '../state/signal';

export type Arrival = { way: 'enter'; code: string } | { way: 'agent'; query: string } | { way: null };
export const arrival = signal<{ now: Arrival }>({ now: { way: null } });
const PLACE = 'place';

const read = (): Arrival => {
  const [, code] = /^#enter\/([\w-]+)$/.exec(location.hash) ?? [];
  if (code) return { way: 'enter', code };
  const asked = /\/agent\/?$/.test(location.pathname) && new URLSearchParams(location.search).has('client_id');
  return asked ? { way: 'agent', query: location.search } : { way: null };
};
const look = () => {
  const now = read();
  if (now.way || arrival.get().now.way) arrival.set({ now });
};
let failure: string | null = null;
const place = (path: string) => History.prototype.replaceState.call(history, history.state, '', path);
export function watchArrival() {
  failure = new URLSearchParams(location.search).get('error');
  const kept = sessionStorage.getItem(PLACE);
  sessionStorage.removeItem(PLACE);
  if (failure) place(location.pathname + location.hash);
  else if (kept) place(kept);
  look();
  addEventListener('popstate', look);
  addEventListener('hashchange', look);
}
export const keepArrival = () => sessionStorage.setItem(PLACE, location.pathname + location.search + location.hash);
export function leaveArrival() {
  history.replaceState(null, '', at('/'));
  arrival.set({ now: { way: null } });
}
export const enterWith = (code: string) => void (location.hash = `enter/${code}`);

export function takeFailure() {
  const taken = failure;
  failure = null;
  return taken;
}
