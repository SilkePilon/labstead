import { type Frame, mix, type Paint, type Rgb, ramp, shade, WHITE } from './engine';
import { noise } from './noise';

export const LAND = { wide: 480, high: 240 };
let land: Uint8Array | null = null;
export const setLand = (data: Uint8Array) => {
  land = data;
};

export type Point = readonly [number, number, number];
const rad = Math.PI / 180;
export const pointAt = (lat: number, lon: number): Point => [
  Math.cos(lat * rad) * Math.sin(lon * rad),
  Math.sin(lat * rad),
  Math.cos(lat * rad) * Math.cos(lon * rad),
];

export interface Flight {
  at: Point;
  start: number;
  bad?: boolean;
}
export interface PlanetLook {
  tone: Rgb;
  spin: number;
  tilt: number;
  cx: number;
  cy: number;
  r: number;
  home: Point;
  flights: Flight[];
  cities: Point[];
  time: number;
}

const SUN = (() => {
  const v = [-0.52, 0.5, 0.6];
  const k = Math.hypot(...(v as [number, number, number]));
  return v.map((n) => n / k) as unknown as Point;
})();
const AIR = 0.13;
const stars = Array.from({ length: 70 }, (_, i) => ({
  x: noise(i * 3.7, 2),
  y: noise(i * 9.1, 8),
  at: noise(i * 5.3, 14),
}));

export function makePlanet(look: (width: number, height: number, tick: number) => PlanetLook): Paint {
  let key = '';
  let cells = new Int32Array(0);
  let lon = new Float32Array(0);
  let row = new Int16Array(0);
  let lands = new Float32Array(0);
  let seas = new Float32Array(0);
  let air = new Int32Array(0);
  let haze = new Float32Array(0);
  let tones: Rgb[] = [];
  let ink = '';

  const prepare = (width: number, height: number, { cx, cy, r, tilt }: PlanetLook) => {
    const list: number[] = [];
    const lons: number[] = [];
    const rows: number[] = [];
    const bright: number[] = [];
    const deep: number[] = [];
    const halo: number[] = [];
    const strength: number[] = [];
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const nx = (x + 0.5 - cx) / r;
        const ny = (cy - y - 0.5) / r;
        const r2 = nx * nx + ny * ny;
        if (r2 <= 1) {
          const nz = Math.sqrt(1 - r2);
          const lit = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
          const day = Math.max(0, Math.min(1, (lit + 0.16) / 1.1));
          const rim = (1 - nz) ** 2.6;
          const facing = Math.max(0, Math.min(1, lit + 0.55));
          const y1 = ny * ct - nz * st;
          const z1 = ny * st + nz * ct;
          list.push(y * width + x);
          lons.push(Math.atan2(nx, z1));
          rows.push(
            Math.max(
              0,
              Math.min(
                LAND.high - 1,
                Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, y1))) / Math.PI) * LAND.high),
              ),
            ),
          );
          bright.push(0.1 + 0.95 * day ** 0.8 + 0.2 * rim * facing);
          deep.push(0.02 + 0.17 * day + 0.62 * rim * facing);
        } else {
          const far = Math.sqrt(r2) - 1;
          if (far > AIR) continue;
          const k = 1 + far;
          const facing = Math.max(0, Math.min(1, (nx / k) * SUN[0] * 1.2 + (ny / k) * SUN[1] * 1.2 + 0.42));
          const glow = (1 - far / AIR) ** 2.4 * (0.1 + 0.6 * facing);
          if (glow < 0.012) continue;
          halo.push(y * width + x);
          strength.push(glow);
        }
      }
    cells = Int32Array.from(list);
    lon = Float32Array.from(lons);
    row = Int16Array.from(rows);
    lands = Float32Array.from(bright);
    seas = Float32Array.from(deep);
    air = Int32Array.from(halo);
    haze = Float32Array.from(strength);
  };

  return (frame: Frame, tick) => {
    const { width, height } = frame;
    const now = look(width, height, tick);
    const next = [width, height, now.cx, now.cy, now.r, now.tilt].join();
    if (next !== key) {
      key = next;
      prepare(width, height, now);
    }
    if (ink !== now.tone.join()) {
      ink = now.tone.join();
      tones = ramp(now.tone);
    }
    const put = (cell: number, strength: number) =>
      shade(frame, tones, cell % width, Math.floor(cell / width), strength);
    for (const star of stars) {
      const x = Math.floor(star.x * width);
      const y = Math.floor(star.y * height);
      if (Math.hypot(x - now.cx, y - now.cy) < now.r * (1 + AIR)) continue;
      frame.dot(x, y, WHITE, 0.1 + 0.16 * Math.max(0, Math.sin(now.time * 0.7 + star.at * 40)));
    }
    for (let i = 0; i < air.length; i++) put(air[i]!, haze[i]!);
    const turn = now.spin / (2 * Math.PI) + 0.5;
    for (let i = 0; i < cells.length; i++) {
      let u = lon[i]! / (2 * Math.PI) + turn;
      u -= Math.floor(u);
      put(cells[i]!, land && land[row[i]! * LAND.wide + Math.floor(u * LAND.wide)] ? lands[i]! : seas[i]!);
    }

    const cs = Math.cos(now.spin);
    const ss = Math.sin(now.spin);
    const ct = Math.cos(now.tilt);
    const st = Math.sin(now.tilt);
    const view = (w: Point): Point => {
      const x1 = w[0] * cs - w[2] * ss;
      const z1 = w[0] * ss + w[2] * cs;
      return [x1, w[1] * ct + z1 * st, -w[1] * st + z1 * ct];
    };
    const plot = (v: Point, lift = 1) =>
      [Math.floor(now.cx + v[0] * now.r * lift), Math.floor(now.cy - v[1] * now.r * lift)] as const;
    const light = mix(now.tone, WHITE, 0.35);

    for (const city of now.cities) {
      const v = view(city);
      if (v[2] < 0.12) continue;
      const [x, y] = plot(v);
      if (Math.hypot(x - now.cx - view(now.home)[0] * now.r, y - now.cy + view(now.home)[1] * now.r) < now.r * 0.12)
        continue;
      frame.over(x, y, WHITE, 0.95);
      frame.over(x + 1, y, light, 0.7);
    }

    for (const flight of now.flights) {
      const age = now.time - flight.start;
      if (age < 0 || age > 5) continue;
      const lead: Rgb = flight.bad ? [255, 178, 178] : WHITE;
      const trail: Rgb = flight.bad ? [224, 90, 101] : light;
      const angle = Math.acos(
        Math.max(-1, Math.min(1, flight.at[0] * now.home[0] + flight.at[1] * now.home[1] + flight.at[2] * now.home[2])),
      );
      const steps = Math.max(10, Math.round(angle * now.r * 1.15));
      const head = Math.min(1, age / 1.9);
      const tail = Math.max(0, (age - 1.1) / 2);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (t > head || t < tail) continue;
        const a = Math.sin((1 - t) * angle) / Math.sin(angle);
        const b = Math.sin(t * angle) / Math.sin(angle);
        const v = view([
          flight.at[0] * a + now.home[0] * b,
          flight.at[1] * a + now.home[1] * b,
          flight.at[2] * a + now.home[2] * b,
        ]);
        const lift = 1 + 0.3 * Math.sin(Math.PI * t) * Math.min(1, angle);
        if (v[2] < 0 && Math.hypot(v[0], v[1]) * lift < 1) continue;
        const [x, y] = plot(v, lift);
        const fresh = 1 - Math.min(1, (head - t) / 0.55);
        frame.over(x, y + 1, [9, 13, 24], 0.55);
        frame.over(x, y, t > head - 0.05 ? lead : trail, 0.45 + 0.55 * fresh);
        if (t > head - 0.02 && head < 1)
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const)
            frame.over(x + dx, y + dy, lead, 0.75);
      }
      const v = view(flight.at);
      if (v[2] > 0.05 && age < 2.4) {
        const [x, y] = plot(v);
        const grow = Math.min(1, age / 1.3);
        ring(frame, x, y, 1.5 + grow * 6, v[2], lead, 1 - grow);
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) frame.dot(x + i, y + j, lead);
      }
    }
    const h = view(now.home);
    if (h[2] > 0.05) {
      const [x, y] = plot(h);
      const pulse = (now.time / 2.8) % 1;
      ring(frame, x, y, 3 + pulse * now.r * 0.12, h[2], WHITE, (1 - pulse) ** 1.4 * 0.85);
      for (let j = -2; j < 3; j++)
        for (let i = -2; i < 3; i++) if (Math.abs(i) + Math.abs(j) < 4) frame.dot(x + i, y + j, [14, 24, 48]);
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) frame.dot(x + i, y + j, WHITE);
    }
  };
}

function ring(frame: Frame, cx: number, cy: number, r: number, squash: number, ink: Rgb, fade: number) {
  const reach = Math.ceil(r) + 1;
  for (let y = -reach; y <= reach; y++)
    for (let x = -reach; x <= reach; x++)
      if (Math.abs(Math.hypot(x, y / Math.max(squash, 0.3)) - r) < 0.5) frame.over(cx + x, cy + y, ink, fade);
}
