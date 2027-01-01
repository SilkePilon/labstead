import type { Boot } from '@labstead/protocol';
import { applyLook } from '../state/look';
import { signal } from '../state/signal';
import { setBase } from './base';
import { ask, onSignedOut, run } from './call';
import { born } from './fresh';
import { closeLine, openLine } from './line';
import { docOf, fill, follow, forgetAll, setDoc } from './topics';

export type Inside = Extract<Boot, { state: 'setup' | 'ready' }>;
export const session = signal<{ boot: Boot | null; failed: boolean }>({ boot: null, failed: false });

export const isInside = (boot: Boot | null): boot is Inside => boot?.state === 'ready' || boot?.state === 'setup';
export const inside = () => {
  const { boot } = session.get();
  return isInside(boot) ? boot : null;
};
export const useInside = <T>(pick: (boot: Inside) => T, none: T) =>
  session.use(({ boot }) => (isInside(boot) ? pick(boot) : none));

const showLook = () => {
  const settings = docOf('settings');
  if (settings) applyLook(settings.look);
};
let unfollow: (() => void) | null = null;
function enter(boot: Boot) {
  setBase(boot.base);
  if (isInside(boot)) {
    born(boot.build);
    fill('boards', boot.boards);
    fill('plugins', boot.plugins);
    setDoc('settings', boot.settings);
    setDoc('me', boot.me);
    showLook();
    unfollow ??= follow('settings', showLook);
    openLine();
  } else {
    unfollow?.();
    unfollow = null;
    applyLook({ accent: boot.look.accent, ground: boot.look.ground });
    closeLine();
    forgetAll();
  }
  session.set({ boot, failed: false });
}

const fetchBoot = () => ask<Boot>('/api/boot', undefined, 'GET');
function readPage(): Boot | null {
  const text = document.getElementById('boot')?.textContent;
  return text ? (JSON.parse(text) as Boot | null) : null;
}

export async function start() {
  try {
    enter(readPage() ?? (await fetchBoot()));
  } catch {
    session.set({ failed: true });
  }
}
export async function renew() {
  try {
    enter(await fetchBoot());
  } catch {
    session.set({ failed: true });
  }
}
export async function signOut() {
  await run('login.leave', { everywhere: false });
  await renew();
}
onSignedOut(() => void (inside() && renew()));
