import { ui } from '../state/ui';
import { at } from './base';

const LOOK = 2000;
const ONCE = 30_000;
const KEY = 'reloaded';

let own: string | undefined;
let waits: ReturnType<typeof setInterval> | undefined;

const isTyping = () => {
  const on = document.activeElement;
  return (on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement) && on.value !== '';
};
const isBusy = () => ui.get().editing || isTyping();

export const born = (build: string) => {
  own ??= build;
};
export function heard(build: string | undefined) {
  if (!build || !own || build === own || waits) return;
  const reload = () => !isBusy() && location.reload();
  reload();
  waits = setInterval(reload, LOOK);
}
export async function partMissing() {
  if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < ONCE) return;
  const answer = await fetch(at('/api/boot'), { cache: 'no-store' }).catch(() => null);
  if (!answer?.ok) return;
  sessionStorage.setItem(KEY, String(Date.now()));
  location.reload();
}
