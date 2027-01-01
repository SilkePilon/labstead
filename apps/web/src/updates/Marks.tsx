import type { Grade, UpdateNeed, UpdateTarget } from '@labstead/protocol';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { Settle, Working } from '../dither/busy';
import { Dither } from '../dither/charts';
import { hex, mint, type Paint, ramp } from '../dither/engine';
import { type Look, type Order, shine } from '../dither/shine';
import { glow } from '../dither/trouble';
import { Link, Passed } from '../dither/wire';
import { useItem } from '../live/hooks';
import { useTint } from '../state/look';
import { Chip } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { AppMark, MachineMark } from '../ui/logo';
import { needs } from './needs';

export const AMBER = '#e5a95e';
export const RED = '#e05a65';

export function Glow({ tone, strength = 0.8 }: { tone: string; strength?: number }) {
  const paint = useMemo<Paint>(() => {
    const tones = ramp(hex(tone));
    return (frame) => glow(frame, tones, strength, (_, v) => v * 0.94);
  }, [tone, strength]);
  return <Dither paint={paint} className="fill" />;
}

const upward: Look['at'] = (_, v) => v * 0.94;
const amber = ramp(hex(AMBER));
const crimson = ramp(hex(RED));
const calm: Record<'look' | 'stop' | 'done', Look> = {
  look: { tones: amber, peak: 0.8, at: upward },
  stop: { tones: crimson, peak: 0.8, at: upward },
  done: { tones: mint, peak: 0.8, at: upward },
};
const fromBelow: Order = (_, v) => 1 - v;
const fromLogo: Order = (u, v, w, h) => Math.min(1, Math.hypot(u * w - 26, v * h - 26) / (w * 0.6));

function Shining({ look, order, className }: { look: Look | null; order: Order; className: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const light = useRef<ReturnType<typeof shine> | null>(null);
  useLayoutEffect(() => {
    const made = shine(host.current!, look, order);
    light.current = made;
    return () => made.stop();
  }, []);
  useLayoutEffect(() => light.current?.turn(look), [look]);
  return <span ref={host} className={`plot ${className}`} aria-hidden />;
}

const MachineTarget = ({ target, size }: { target: UpdateTarget; size: number }) => (
  <MachineMark machine={useItem('machine', target.id).item ?? { name: target.name }} size={size} />
);
const Plain = ({ target, size }: { target: UpdateTarget; size: number }) =>
  target.logo || target.kind === 'app' || target.kind === 'site' ? (
    <AppMark name={target.logo} label={target.name} size={size} />
  ) : (
    <MachineTarget target={target} size={size} />
  );

export function Mark({
  target,
  size,
  grade = 'ok',
  busy,
  done,
  from,
}: {
  target: UpdateTarget;
  size: number;
  grade?: Grade;
  busy?: boolean;
  done?: boolean;
  from?: string;
}) {
  const tint = useTint();
  const moving = useMemo<Look>(
    () => ({
      tones: ramp(hex(tint)),
      peak: 0.6,
      at: (_, v, tick) => 0.2 + 0.62 * ((v + tick * 0.05) % 1),
      live: true,
    }),
    [tint],
  );
  const look = busy ? moving : done ? calm.done : grade === 'ok' ? null : calm[grade];
  const lit = useRef(false);
  if (look) lit.current = true;
  return (
    <span
      className="up-mark"
      data-from={from}
      data-light={busy ? 'busy' : done ? 'done' : grade}
      style={{ width: size }}
    >
      <Plain target={target} size={size} />
      {lit.current && <Shining look={look} order={fromBelow} className="up-lit" />}
    </span>
  );
}

export const NeedIcons = ({ list, size = 16 }: { list: readonly UpdateNeed[]; size?: number }) => (
  <span className="needs">
    {list.map((id) => {
      const need = needs[id];
      return (
        <Tooltip key={id} content={need.name}>
          <span role="img" aria-label={need.name} className={`need ${need.tone}`}>
            <Icon name={need.icon} size={size} />
          </span>
        </Tooltip>
      );
    })}
  </span>
);

export function HeadLight({ grade, done }: { grade: Grade; done?: boolean }) {
  const tint = useTint();
  const look = useMemo<Look>(
    () => ({
      tones: done ? mint : grade === 'look' ? amber : grade === 'stop' ? crimson : ramp(hex(tint)),
      peak: 0.5,
      at: (u, v, _, w, h) => 0.86 * Math.max(0, 1 - Math.hypot((u * w - 26) / 156, (v * h - 26) / 82)),
    }),
    [grade, done, tint],
  );
  return <Shining look={look} order={fromLogo} className="up-light" />;
}

export const Sign = ({ grade }: { grade: Grade }) => (
  <Icon
    name={grade === 'ok' ? 'check' : grade === 'look' ? 'alert' : 'close'}
    size={15}
    weight={2}
    className={`up-sign ${grade}`}
  />
);

export interface Stop {
  id: string;
  mark?: string;
  icon: IconName;
  name: string;
  time?: string;
  bad?: boolean;
}
function Cheer({ after }: { after: number }) {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSince(performance.now()), after);
    return () => clearTimeout(timer);
  }, []);
  return since === null ? null : <Settle since={since} />;
}
const STEP = 300;
export function Path({ stops, at, done, cheer }: { stops: Stop[]; at: number; done?: boolean; cheer?: boolean }) {
  return (
    <ol
      className="up-path"
      data-done={done || undefined}
      style={{ gridTemplateColumns: `repeat(${stops.length}, 1fr)` }}
    >
      {stops.map((stop, i) => {
        const state = i < at ? 'past' : i === at ? 'now' : 'later';
        return (
          <li key={stop.id} data-state={stop.bad ? 'bad' : state}>
            {i > 0 &&
              (done ? (
                <Passed after={cheer ? 160 + (i - 1) * STEP : undefined} className="up-link" />
              ) : (
                <Link state={stop.bad ? 'off' : i < at ? 'on' : i === at ? 'busy' : 'off'} className="up-link" />
              ))}
            <span className="app-card">
              {stop.bad ? <Glow tone={RED} /> : state === 'now' && <Working />}
              {cheer && <Cheer after={100 + i * STEP} />}
              {stop.mark ? (
                <AppMark name={stop.mark} label={stop.name} size={44} />
              ) : (
                <Chip icon={stop.icon} size={44} />
              )}
            </span>
            <b>{stop.name}</b>
            <span className="tab">
              {stop.bad ? 'Failed' : state === 'past' ? (stop.time ?? 'Done') : state === 'now' ? 'Now' : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
