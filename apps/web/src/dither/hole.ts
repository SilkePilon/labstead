import { type Paint, type Rgb, ramp, shade } from './engine';
import { noise } from './noise';

const EDGE = (3 * Math.sqrt(3)) / 2;
const FAR = 34;
const PATHS = 420;
const TURNS = 440;
const TURN = (2.6 * Math.PI) / TURNS;

let paths: Float32Array | null = null;
function bend() {
  if (paths) return paths;
  const all = new Float32Array(PATHS * TURNS).fill(-1);
  const h = TURN / 4;
  for (let i = 0; i < PATHS; i++) {
    const t = (i / (PATHS - 1)) * 2 - 1;
    const b = Math.max(0.02, t < 0 ? EDGE - EDGE * t * t : EDGE + (FAR - EDGE) * t * t);
    let u = 0;
    let w = 1 / b;
    for (let a = 0; a < TURNS; a++) {
      if (a && (u <= 0 || u >= 1)) break;
      all[i * TURNS + a] = u;
      for (let s = 0; s < 4; s++) {
        w += (1.5 * u * u - u) * h;
        u += w * h;
      }
    }
  }
  paths = all;
  return all;
}
function radius(table: Float32Array, b: number, angle: number) {
  const t = b < EDGE ? -Math.sqrt((EDGE - b) / EDGE) : Math.sqrt((Math.min(b, FAR) - EDGE) / (FAR - EDGE));
  const p = ((t + 1) / 2) * (PATHS - 1);
  const i = Math.min(PATHS - 2, Math.floor(p));
  const a = angle / TURN;
  const j = Math.floor(a);
  if (j >= TURNS - 1) return 0;
  const read = (row: number) => {
    const one = table[row * TURNS + j]!;
    const two = table[row * TURNS + j + 1]!;
    return one < 0 || two < 0 ? -1 : one + (two - one) * (a - j);
  };
  const low = read(i);
  const high = read(i + 1);
  if (low <= 0 || high <= 0) return 0;
  return 1 / (low + (high - low) * (p - i));
}

const IN = 2.7;
const OUT = 11;
const RINGS = 44;
const ROUND = 1024;
const dust = Array.from({ length: RINGS + 1 }, (_, ring) => {
  const own = 0.55 + 0.75 * noise(ring * 1.7, 31);
  return Float32Array.from({ length: ROUND }, (_, i) => {
    const wave = (parts: number, seed: number) => {
      const p = (i / ROUND) * parts;
      const near = noise(p, seed + ring * 3);
      const wrap = noise(p - parts, seed + ring * 3);
      const mix = Math.max(0, (p / parts - 0.85) / 0.15);
      return near * (1 - mix) + wrap * mix;
    };
    return own * (0.25 + 0.6 * wave(5, 7) + 0.45 * wave(13, 91) * wave(29, 17));
  });
});
const speeds = Array.from({ length: RINGS + 1 }, (_, ring) => 30 * (IN / (IN + (ring / RINGS) * (OUT - IN))) ** 1.5);
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface HoleLook {
  tone: Rgb;
  cx: number;
  cy: number;
  scale: number;
  tilt: number;
  roll: number;
  power: number;
  pace: number;
}

export function makeHole(look: (width: number, height: number, tick: number) => HoleLook): Paint {
  let key = '';
  let cells = new Int32Array(0);
  let base = new Float32Array(0);
  let rings = new Float32Array(0);
  let around = new Int16Array(0);
  let light = new Float32Array(0);
  let last = -1;
  let run = 400;
  let tones: Rgb[] = [];
  let ink = '';
  let falls: { start: number; at: number }[] = [];

  const prepare = (width: number, height: number, { cx, cy, scale, tilt, roll }: HoleLook) => {
    const table = bend();
    const s = Math.sin(tilt);
    const c = Math.cos(tilt);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const cell: number[] = [];
    const strength: number[] = [];
    const ring: number[] = [];
    const turn: number[] = [];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const px = (x + 0.5 - cx) / scale;
        const py = (cy - y - 0.5) / scale;
        const X = px * cr + py * sr;
        const Y = py * cr - px * sr;
        const b = Math.max(0.02, Math.hypot(X, Y));
        const first = Math.atan2(s, (-Y / b) * c);
        let behind = 1;
        for (let order = 0; order < 2; order++) {
          const angle = first + order * Math.PI;
          const r = radius(table, b, angle);
          if (r < IN || r > OUT) continue;
          const across = r * Math.sin(angle) * (X / b);
          const deep = r * (Math.cos(angle) * c - Math.sin(angle) * (Y / b) * s);
          const shift = (1 / Math.sqrt(1 - 1.5 / r)) * (1 - Math.sqrt(0.5 / (r * r * r)) * X * c);
          const glow = smooth(IN, IN + 0.7, r) * (IN / r) ** 1.15 * (1 - smooth(OUT * 0.42, OUT, r));
          cell.push(y * width + x);
          strength.push((behind * glow * 1.75) / shift ** 1.55);
          ring.push(((r - IN) / (OUT - IN)) * RINGS);
          turn.push(Math.floor((Math.atan2(across, deep) / (2 * Math.PI) + 1) * ROUND) % ROUND);
          behind *= 1 - Math.min(1, glow * 2.2);
        }
      }
    cells = Int32Array.from(cell);
    base = Float32Array.from(strength);
    rings = Float32Array.from(ring);
    around = Int16Array.from(turn);
    light = new Float32Array(width * height);
  };

  return (frame, tick) => {
    const { width, height } = frame;
    const now = look(width, height, tick);
    const next = [width, height, now.cx, now.cy, now.scale, now.tilt, now.roll].join();
    if (next !== key) {
      key = next;
      prepare(width, height, now);
    }
    if (ink !== now.tone.join()) {
      ink = now.tone.join();
      tones = ramp(now.tone);
    }
    if (last >= 0) run += Math.min(4, tick - last) * now.pace;
    last = tick;
    light.fill(0);
    falls = falls.filter((f) => run - f.start < 46);
    if (now.pace > 0.6 && falls.length < 3 && noise(run * 0.37, 3) > 0.62 && (falls.at(-1)?.start ?? -99) < run - 11)
      falls.push({ start: run, at: Math.floor(noise(run * 1.9, 77) * ROUND) });
    const drops = falls.map((f) => {
      const age = (run - f.start) / 46;
      const ring = RINGS * (1 - age ** 1.25);
      return { ring, at: f.at + 150 * age + 1500 * age * age * age, fade: Math.min(1, age * 5) };
    });
    for (let i = 0; i < cells.length; i++) {
      const at = rings[i]!;
      const ring = Math.floor(at);
      const part = at - ring;
      const p = around[i]!;
      const a = dust[ring]![(p + Math.floor(run * speeds[ring]!)) & 1023]!;
      const b = dust[Math.min(RINGS, ring + 1)]![(p + Math.floor(run * speeds[Math.min(RINGS, ring + 1)]!)) & 1023]!;
      let glow = base[i]! * (a + (b - a) * part) * now.power;
      for (const drop of drops) {
        const off = Math.abs(at - drop.ring);
        if (off > 2.2) continue;
        const behind = (p + Math.floor(drop.at)) & 1023;
        if (behind < 190) glow += (1 - off / 2.2) * (1 - behind / 190) * 0.75 * drop.fade;
      }
      light[cells[i]!]! += glow;
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const strength = light[y * width + x]!;
        if (strength < 0.012) continue;
        shade(frame, tones, x, y, strength);
      }
  };
}
