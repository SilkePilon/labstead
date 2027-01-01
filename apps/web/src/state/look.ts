import type { Settings } from '@labstead/protocol';
import { signal } from './signal';

export type Look = Settings['look'];
export const look = signal<Look>({
  accent: '#a8c8ff',
  ground: 'glow',
  health: true,
  size: 100,
  corners: 'round',
  motion: true,
});
export const useTint = () => look.use((now) => now.accent);
export const tintNow = () => look.get().accent;

const radius = { round: 20, small: 10, none: 3 };
export function applyLook(next: Partial<Look>) {
  look.set(next);
  const { accent, corners, size, motion } = look.get();
  const { style, dataset } = document.documentElement;
  style.setProperty('--tint', accent);
  style.setProperty('--tile-radius', `${radius[corners]}px`);
  style.setProperty('zoom', size === 100 ? '' : String(size / 100));
  dataset.corners = corners;
  if (motion) delete dataset.still;
  else dataset.still = '';
}
