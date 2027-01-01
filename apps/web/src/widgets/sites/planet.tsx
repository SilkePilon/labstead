import {
  type CSSProperties,
  type PointerEvent as ReactPointer,
  type RefObject,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Dither, useTone } from '../../dither/charts';
import { type Paint, still } from '../../dither/engine';
import { onLand } from '../../dither/land';
import { type Flight, makePlanet, type Point, pointAt } from '../../dither/planet';
import { useFormat } from '../../format';
import { useSettings } from '../../live/hooks';
import { useWheel } from '../../ui/wheel';
import { homeOf, type Spot, spotOf } from './places';
import type { Ranked } from './use-sites';

type Place = (w: number, h: number) => { cx: number; cy: number; r: number };
const CLOSEST = 2.2;
const LASTS = 5;
const FIRST = 3;
const rad = Math.PI / 180;
interface Pose {
  spin: number;
  tilt: number;
  drag: boolean;
  speed: number;
  led: boolean;
}
const mixed = (a: number, b: number, t: number) => a + (b - a) * t;
const closeness = (near: number) => Math.min(1, (near - 1) / 0.6);
function useNear(area: RefObject<HTMLElement | null>, pose: RefObject<Pose>, home: Spot, rest: number, on: boolean) {
  const [beat, redraw] = useReducer((n: number) => n + 1, 0);
  const go = useRef({ now: 1, goal: 1, frame: 0 }).current;
  useEffect(() => () => cancelAnimationFrame(go.frame), []);
  const turn = (steps: number) => {
    const at = pose.current;
    go.goal = Math.max(1, Math.min(CLOSEST, go.goal * 1.2 ** steps));
    if (go.goal < 1.01) go.goal = 1;
    if (go.goal === 1) at.led = false;
    cancelAnimationFrame(go.frame);
    let last = performance.now();
    const step = () => {
      const time = performance.now();
      const pull = (slow: number) => (still() ? 1 : 1 - Math.exp((last - time) / slow));
      go.now += (go.goal - go.now) * pull(80);
      if (Math.abs(go.goal - go.now) < 0.004) go.now = go.goal;
      const close = closeness(go.now);
      const wanted = home[1] * rad - at.spin;
      const across = at.led ? 0 : Math.atan2(Math.sin(wanted), Math.cos(wanted)) * close;
      const down = at.led ? 0 : mixed(rest, -home[0] * rad, close) - at.tilt;
      at.spin += across * pull(130);
      at.tilt += down * pull(130);
      last = time;
      redraw();
      if (go.now !== go.goal || Math.abs(across) + Math.abs(down) > 0.004) go.frame = requestAnimationFrame(step);
    };
    step();
  };
  useWheel(area, on ? turn : undefined);
  return { near: go.now, beat };
}

interface City {
  point: Point;
  count: number;
}
const pickOf = (cities: City[]) => {
  const total = cities.reduce((sum, { count }) => sum + Math.sqrt(count), 0);
  let left = Math.random() * total;
  return cities.find(({ count }) => (left -= Math.sqrt(count)) <= 0) ?? cities[0];
};
export function Planet({
  countries,
  place,
  near: canZoom = false,
  className,
}: {
  countries: readonly Ranked[];
  place: Place;
  near?: boolean;
  className?: string;
}) {
  const format = useFormat();
  const tone = useTone();
  const zone = useSettings()?.units.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const home = useMemo(() => homeOf(zone), [zone]);
  const cities = useMemo(
    () =>
      countries.flatMap(({ id, count }): City[] => {
        const spot = spotOf(id);
        return spot ? [{ point: pointAt(spot[0], spot[1]), count }] : [];
      }),
    [countries],
  );
  const tilt = -0.42;
  const area = useRef<HTMLDivElement>(null);
  const turn = useRef<Pose>({ spin: home[1] * rad + 0.26, tilt, drag: false, speed: 0, led: false });
  const { near, beat } = useNear(area, turn, home, tilt, canZoom);
  const points = useMemo(() => cities.map(({ point }) => point), [cities]);
  const latest = useRef({ tone, place, near, cities, points, home });
  latest.current = { tone, place, near, cities, points, home };
  const [, ready] = useState(0);
  const flights = useRef<Flight[]>([]);
  const arrived = useRef<Point[]>([]);
  const before = useRef<readonly Ranked[] | null>(null);
  useEffect(() => onLand(() => ready((n) => n + 1)), []);
  useEffect(() => {
    const old = before.current && new Map(before.current.map(({ id, count }) => [id, count]));
    before.current = countries;
    if (!old) return;
    for (const { id, count } of countries) {
      const spot = count > (old.get(id) ?? 0) && spotOf(id);
      if (spot) arrived.current.push(pointAt(spot[0], spot[1]));
    }
  }, [countries]);
  const paint = useMemo<Paint>(() => {
    let last = -1;
    let next = 0;
    return makePlanet((w, h, tick) => {
      const time = tick * 0.166;
      const now = turn.current;
      const { cities: known } = latest.current;
      if (last < 0) {
        flights.current = known.slice(1, 1 + FIRST).map(({ point }, i) => ({ at: point, start: time - 1.5 + i * 0.6 }));
        next = time + 0.8;
      } else if (tick !== last) {
        if (!now.drag) {
          now.spin += now.speed / latest.current.near - 0.011 * (1 - closeness(latest.current.near));
          now.speed *= 0.82;
        }
        if (time > next) {
          const at = arrived.current.shift() ?? pickOf(known)?.point;
          flights.current = flights.current.filter((flight) => time - flight.start < LASTS);
          if (at) flights.current.push({ at, start: time });
          next = time + (arrived.current.length ? 0.7 : 2.2 + Math.random() * 1.8);
        }
      }
      last = tick;
      const spot = latest.current.place(w, h);
      const [lat, lon] = latest.current.home;
      return {
        tone: latest.current.tone,
        spin: now.spin,
        tilt: now.tilt,
        home: pointAt(lat, lon),
        flights: flights.current,
        cities: latest.current.points,
        time,
        ...spot,
        r: spot.r * latest.current.near,
      };
    });
  }, []);
  const shown = useMemo<Paint>(() => (frame, tick) => paint(frame, tick), [paint, tone.join(), beat, points]);
  const pull = (event: ReactPointer<HTMLElement>) => {
    const now = turn.current;
    const globe = event.currentTarget;
    let last = { x: event.clientX, y: event.clientY };
    let far = 0;
    now.drag = true;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - last.x;
      far += Math.abs(dx) + Math.abs(e.clientY - last.y);
      if (far > 6) now.led = true;
      now.speed = -dx * 0.006;
      now.spin -= (dx * 0.009) / near;
      now.tilt = Math.max(-1.1, Math.min(0.9, now.tilt - ((e.clientY - last.y) * 0.006) / near));
      last = { x: e.clientX, y: e.clientY };
    };
    const end = () => {
      now.drag = false;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (far > 6) globe.addEventListener('click', (e) => e.stopPropagation(), { once: true, capture: true });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  return (
    <div
      ref={area}
      role="img"
      aria-label={`Visitors from ${format.plural(countries.length, 'place')}`}
      className={`globe ${className ?? ''}`}
      style={near > 1 ? ({ '--near': near } as CSSProperties) : undefined}
      data-near={near > 1 || undefined}
      onPointerDown={pull}
    >
      <Dither paint={shown} live className="fill" />
    </div>
  );
}
