import { type RefObject, useEffect, useRef } from 'react';

const NOTCH = 120;
const SLACK = 12;
const REST = 220;
const perMode = [3, 40, NOTCH];

let began: Element | null = null;
let gesture = 0;
let last = -Infinity;
if (typeof window !== 'undefined')
  addEventListener(
    'wheel',
    (event) => {
      if (event.timeStamp - last > REST) {
        began = event.target as Element;
        gesture++;
      }
      last = event.timeStamp;
    },
    { capture: true, passive: true },
  );

const turned = (event: WheelEvent & { wheelDeltaY?: number }) =>
  event.wheelDeltaY ?? -event.deltaY * perMode[event.deltaMode]!;
const canScroll = (from: Element) => {
  for (let node = from.parentElement; node && !node.matches('[role=dialog]'); node = node.parentElement)
    if (
      node.scrollHeight - node.clientHeight > 1 &&
      (node === document.documentElement || /auto|scroll/.test(getComputedStyle(node).overflowY))
    )
      return true;
  return false;
};

export type Turn = (steps: number, event: WheelEvent) => void;

export function useWheel(
  zone: RefObject<HTMLElement | null>,
  turn?: Turn,
  { pause = 0, press = false }: { pause?: number; press?: boolean } = {},
) {
  const latest = useRef(turn);
  latest.current = turn;
  const on = Boolean(turn);
  useEffect(() => {
    const node = zone.current;
    if (!node || !on) return;
    let sum = 0;
    let seen = -1;
    let stepped = -Infinity;
    let taken = false;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented || Math.abs(event.deltaX) > Math.abs(event.deltaY))
        return;
      if (!began || !node.contains(began) || (!taken && canScroll(node))) return;
      event.preventDefault();
      const moved = turned(event);
      const way = Math.sign(moved);
      if (!way) return;
      if (seen !== gesture || Math.sign(sum) !== way) sum = way * (NOTCH - SLACK);
      seen = gesture;
      sum += pause && Math.abs(moved) < NOTCH ? moved / 3 : moved;
      const steps = Math.trunc(sum / NOTCH);
      if (!steps) return;
      sum = pause ? way * (NOTCH - SLACK) : sum - steps * NOTCH;
      if (event.timeStamp - stepped < pause) return;
      stepped = event.timeStamp;
      taken = true;
      latest.current?.(pause ? way : steps, event);
    };
    const down = () => (taken = press);
    const leave = () => (taken = false);
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointerleave', leave);
    return () => {
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointerleave', leave);
    };
  }, [on, pause, press]);
}

export function along<T>(list: readonly T[], value: T, steps: number): T {
  const at = list.indexOf(value);
  return at < 0 ? value : list[Math.max(0, Math.min(list.length - 1, at + steps))]!;
}
