import * as SwitchPrimitive from '@radix-ui/react-switch';
import { motion, useReducedMotion } from 'motion/react';
import { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { Zoom } from '../dither/charts';
import { hex, ramp } from '../dither/engine';
import { flip, type Lit, type Spot } from '../dither/flip';
import { useTint } from '../state/look';

const FRESH = 2500;
const middle: Spot = { u: 0.5, v: 0.5 };

export function Light({ on, look, from }: { on: boolean; look: Lit; from?: Spot }) {
  const zoom = useContext(Zoom);
  const host = useRef<HTMLSpanElement>(null);
  const lamp = useRef<ReturnType<typeof flip> | null>(null);
  const press = useRef({ spot: middle, time: -Infinity });
  const start = useRef({ on, look });
  start.current = { on, look };

  useLayoutEffect(() => {
    const node = host.current!;
    const area = node.parentElement!;
    const made = flip(node, start.current.look, start.current.on, zoom);
    lamp.current = made;
    const down = (event: PointerEvent) => {
      const box = node.getBoundingClientRect();
      press.current = {
        spot: { u: (event.clientX - box.left) / box.width, v: (event.clientY - box.top) / box.height },
        time: performance.now(),
      };
    };
    area.addEventListener('pointerdown', down);
    return () => {
      area.removeEventListener('pointerdown', down);
      made.stop();
      lamp.current = null;
    };
  }, [zoom]);
  useLayoutEffect(() => lamp.current?.look(look), [look]);
  useLayoutEffect(() => {
    const { spot, time } = press.current;
    lamp.current?.turn(on, from ?? (performance.now() - time < FRESH ? spot : middle));
  }, [on]);

  return <span ref={host} aria-hidden className="plot fill" />;
}

export const useGlow = (at: Lit['at'], tone?: string) => {
  const tint = useTint();
  return useMemo<Lit>(() => ({ tones: ramp(hex(tone ?? tint)), at }), [tone, tint, at]);
};

const alongTrack = (u: number) => 0.62 + 0.3 * u;
const thumb: Spot = { u: 0.24, v: 0.5 };
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  ...rest
}: {
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
  disabled?: boolean;
  'aria-label': string;
}) {
  const still = useReducedMotion();
  const look = useGlow(alongTrack);
  return (
    <SwitchPrimitive.Root
      {...rest}
      className="switch"
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    >
      <span className="switch-track">
        <Light on={checked} look={look} from={thumb} />
        <motion.span
          className="switch-thumb"
          initial={false}
          animate={{ x: checked ? 18 : 0 }}
          transition={still ? { duration: 0 } : { type: 'spring', visualDuration: 0.26, bounce: 0 }}
        />
      </span>
    </SwitchPrimitive.Root>
  );
}

const fromBelow = (_: number, v: number) => 0.16 + 0.42 * v;
export function Flick({
  on,
  label,
  tone,
  main,
  run,
}: {
  on: boolean;
  label: string;
  tone?: string;
  main?: boolean;
  run: () => void;
}) {
  const look = useGlow(fromBelow, tone);
  return (
    <button
      type="button"
      className={`act flick${main && !on ? ' main' : ''}`}
      aria-pressed={on}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      <Light on={on} look={look} />
      <span className="flick-word">{label}</span>
    </button>
  );
}
