import { type KeyboardEvent, type PointerEvent as ReactPointer, useEffect, useMemo, useRef } from 'react';
import { hex, mix, type Rgb, ramp } from '../../dither/engine';
import type { Lit } from '../../dither/flip';
import { faultOf } from '../../live/call';
import { useTask } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { useTint } from '../../state/look';
import { signal } from '../../state/signal';
import { type IconName, isIcon } from '../../ui/icon';
import { useWheel } from '../../ui/wheel';
import { runOn, useOfferOf } from '../offers';

export type Lamp = ItemOf<'light'>;
export interface Change {
  on?: boolean;
  level?: number;
  temperature?: number;
  color?: string;
}
interface Wish extends Change {
  task?: string;
  fault?: string;
  turn: number;
}
const wishes = signal<{ of: Record<string, Wish> }>({ of: {} });
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const WAIT = 260;
const HOLD = 8000;
const TOLD = 4000;
let turns = 0;
const drop = (id: string, turn: number) =>
  wishes.set(({ of }) => {
    if (of[id]?.turn !== turn) return {};
    const { [id]: _gone, ...rest } = of;
    return { of: rest };
  });
const patch = (id: string, turn: number, next: Partial<Wish>) =>
  wishes.set(({ of }) => (of[id]?.turn === turn ? { of: { ...of, [id]: { ...of[id]!, ...next } } } : {}));
const fail = (id: string, turn: number, fault: string) => {
  wishes.set(({ of }) => (of[id]?.turn === turn ? { of: { ...of, [id]: { fault, turn } } } : {}));
  setTimeout(() => drop(id, turn), TOLD);
};
function send(id: string, turn: number) {
  const { turn: _turn, task: _task, fault: _fault, ...input } = wishes.get().of[id]!;
  runOn('set', { kind: 'light', id }, input).then(
    (task) => {
      patch(id, turn, { task: task.id });
      setTimeout(() => drop(id, turn), HOLD);
    },
    (error) => fail(id, turn, faultOf(error)),
  );
}
export function changeLamp(id: string, change: Change, later = false) {
  const turn = ++turns;
  clearTimeout(timers.get(id));
  wishes.set(({ of }) => {
    const { task: _task, fault: _fault, turn: _turn, ...old } = of[id] ?? { turn };
    const next: Wish = change.on === false ? { on: false, turn } : { ...old, ...change, turn };
    if (change.color) delete next.temperature;
    if (change.temperature) delete next.color;
    return { of: { ...of, [id]: next } };
  });
  if (!later)
    timers.set(
      id,
      setTimeout(() => send(id, turn), WAIT),
    );
}

export function useIsLit() {
  const of = wishes.use((now) => now.of);
  return (lamp: Lamp) => lamp.state === 'online' && (of[lamp.id]?.on ?? lamp.on);
}

const WARM = hex('#f2b979');
const COOL = hex('#d5e2ff');
export const whiteAt = (kelvin: number): Rgb =>
  mix(COOL, WARM, Math.max(0, Math.min(1, (kelvin - 2700) / (6500 - 2700))));
const isColor = (text: string | undefined): text is string => /^#[0-9a-f]{6}$/i.test(text ?? '');

export const iconOfLamp = (lamp: Lamp): IconName =>
  isIcon(lamp.icon) ? lamp.icon : lamp.type === 'plug' ? 'plug' : lamp.type === 'group' ? 'ceiling' : 'bulb';
const same = (lamp: Lamp, wish: Wish) =>
  (wish.on === undefined || wish.on === lamp.on) &&
  (wish.level === undefined || Math.abs(wish.level - (lamp.level ?? 0)) < 1.5) &&
  (wish.temperature === undefined || Math.abs(wish.temperature - (lamp.temperature ?? 0)) < 60) &&
  (wish.color === undefined || wish.color === lamp.color);

export function useLampNow(lamp: Lamp) {
  const wish = wishes.use(({ of }) => of[lamp.id]);
  const task = useTask(wish?.task);
  const may = useOfferOf()(lamp, 'set') !== undefined && lamp.state !== 'offline';
  useEffect(() => {
    if (!wish) return;
    if (task?.state === 'failed') fail(lamp.id, wish.turn, task.fault ?? 'Failed');
    else if (task?.state === 'done' && same(lamp, wish)) drop(lamp.id, wish.turn);
  }, [lamp, wish, task?.state]);
  const dims = lamp.level !== undefined;
  const on = wish?.on ?? lamp.on;
  const kept = useRef(lamp.level || 70);
  const raw = Math.round(wish?.level ?? lamp.level ?? 100);
  if (raw > 0) kept.current = raw;
  const level = !on || lamp.state === 'offline' ? 0 : dims ? raw || kept.current : 100;
  const color = wish?.color ?? (wish?.temperature ? undefined : lamp.color);
  const temperature = wish?.temperature ?? (color ? undefined : lamp.temperature);
  return { level, kept, dims, color, temperature, may, fault: wish?.fault };
}
export function useLamp(lamp: Lamp, field: (level: number) => Lit['at']) {
  const tint = useTint();
  const { level, kept, dims, color, temperature, may, fault } = useLampNow(lamp);
  const { id } = lamp;
  const turnTo = (next: number, later = false) =>
    changeLamp(id, dims ? (next > 0 ? { on: true, level: next } : { on: false }) : { on: next > 0 }, later);
  const flip = () => changeLamp(id, { on: !level });
  const knob = useRef<HTMLButtonElement>(null);
  useWheel(
    knob,
    may && dims && level
      ? (steps) => turnTo(Math.max(5, Math.min(100, (Math.round(level / 5) + steps) * 5)))
      : undefined,
  );
  const shown = level || kept.current;
  const plug = lamp.type === 'plug';
  const look = useMemo<Lit>(() => {
    const at = field((dims ? shown : 100) / 100);
    const tone = isColor(color) ? hex(color) : plug ? hex(tint) : whiteAt(temperature ?? 2700);
    return { tones: ramp(tone), at: (u, v, tick) => at(u, v, tick) * (1 + 0.03 * Math.sin(tick * 0.16 + id.length)) };
  }, [shown, tint, plug, color, temperature, dims]);

  const press = (event: ReactPointer<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const from = event.clientX;
    let to: number | undefined;
    const move = (e: PointerEvent) => {
      if (!dims || (to === undefined && Math.abs(e.clientX - from) < 6)) return;
      to = Math.max(0, Math.min(100, Math.round(((e.clientX - box.left) / box.width) * 20) * 5));
      turnTo(to, true);
    };
    const end = (e: PointerEvent) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (to !== undefined) turnTo(to);
      else if (e.type === 'pointerup') flip();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10 }[event.key];
    if (step && dims) turnTo(Math.max(0, Math.min(100, level + step)));
    else if (event.key === 'Enter' || event.key === ' ') flip();
    else return;
    event.preventDefault();
  };
  const word = fault ? 'Failed' : lamp.state === 'offline' ? 'Offline' : level ? (dims ? `${level}%` : 'On') : 'Off';
  return {
    level,
    word,
    look,
    may,
    button: {
      ref: knob,
      type: 'button' as const,
      role: 'slider',
      title: fault,
      'aria-label': lamp.name,
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': level,
      'aria-valuetext': word,
      'aria-disabled': !may,
      onClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
      ...(may && { onPointerDown: press, onKeyDown: keys }),
    },
  };
}
