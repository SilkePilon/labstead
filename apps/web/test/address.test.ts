import { describe, expect, it } from 'vitest';
import { addressOf, plan, readAddress, type Spot } from '../src/state/address';

const pages = ['home', 'media'];
const at = (page: string, ...trail: Spot['trail']): Spot => ({ page, trail });
const app = { name: 'app', id: 'jellyfin' };
const search = { name: 'search' };

describe('reading and writing', () => {
  it.each([
    at('media'),
    at('home', { ...app, tab: 'logs' }),
    at('home', { name: 'settings', id: undefined, tab: 'names' }),
    at('home', { name: 'file', id: 'a/b #c', tab: undefined }),
  ])('keeps %j', (spot) => {
    const { page, trail } = readAddress(addressOf(spot), pages);
    expect(page).toBe(spot.page);
    expect({ id: undefined, tab: undefined, ...trail[0] }).toEqual({ id: undefined, tab: undefined, ...spot.trail[0] });
  });
  it('accepts a link without a page, as in a notification', () => {
    expect(readAddress('#app/jellyfin/logs', pages)).toEqual(at('home', { ...app, tab: 'logs' }));
    expect(readAddress('#/app/jellyfin', pages)).toEqual(at('home', { ...app, tab: undefined }));
  });
  it('opens the first page for an unknown address', () => {
    expect(readAddress('#gone', pages, () => false)).toEqual(at('home'));
    expect(readAddress('', pages)).toEqual(at('home'));
  });
});

describe('browser history', () => {
  it('adds a step for every window', () => {
    expect(plan([at('home')], 0, at('home', app, search))).toEqual({
      type: 'push',
      spots: [at('home', app), at('home', app, search)],
    });
  });
  it('goes back when windows close', () => {
    const stack = [at('home'), at('home', app), at('home', app, search)];
    expect(plan(stack, 2, at('home'))).toEqual({ type: 'back', by: 2 });
  });
  it('replaces when there is nothing to go back to', () => {
    expect(plan([at('home', app)], 0, at('home'))).toEqual({ type: 'replace' });
  });
  it('replaces a changed tab and adds another page', () => {
    expect(plan([at('home', app)], 0, at('home', { ...app, tab: 'logs' }))).toEqual({ type: 'replace' });
    expect(plan([at('home')], 0, at('media'))).toEqual({ type: 'push', spots: [at('media')] });
    expect(plan([at('home')], 0, at('media'), true)).toEqual({ type: 'replace' });
  });
  it('does nothing when the address is right', () => {
    expect(plan([at('home')], 0, at('home'))).toEqual({ type: 'none' });
  });
});
