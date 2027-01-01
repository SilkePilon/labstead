export type Rgb = readonly [number, number, number];

export const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
].map((v) => (v + 0.5) / 64);

const fract = (n: number) => n - Math.floor(n);
const bayer2 = (x: number, y: number) => fract(Math.floor(x) / 2 + Math.floor(y) * Math.floor(y) * 0.75);
const BAYER4 = Array.from({ length: 16 }, (_, i) => {
  const x = i % 4;
  const y = Math.floor(i / 4);
  return bayer2(x / 2, y / 2) * 0.25 + bayer2(x, y) + 0.5 / 16;
});

export const pass8 = (x: number, y: number, level: number) => level > BAYER8[(y & 7) * 8 + (x & 7)]!;
export const limit4 = (x: number, y: number) => BAYER4[(y & 3) * 4 + (x & 3)]!;

export function hex(value: string): Rgb {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] * t + b[0] * (1 - t),
  a[1] * t + b[1] * (1 - t),
  a[2] * t + b[2] * (1 - t),
];
export const WHITE: Rgb = [255, 255, 255];

export function ramp(tone: Rgb): Rgb[] {
  const floor = Math.min(...tone) * 0.8;
  const scale = 255 / Math.max(1, Math.max(...tone) - floor);
  const base = tone.map((v) => (v - floor) * scale) as unknown as Rgb;
  const step = (dim: number, white: number) =>
    base.map((v) => Math.round(v * dim + (255 - v * dim) * white)) as unknown as Rgb;
  return [step(0.24, 0), step(0.44, 0), step(0.68, 0.02), step(0.88, 0.08), step(1, 0.45)];
}

export const red = ramp(hex('#e05a65'));
export const mint = ramp(hex('#7fd6a4'));

export class Frame {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(image: ImageData, width: number, height: number) {
    this.data = image.data;
    this.width = width;
    this.height = height;
  }
  dot(x: number, y: number, [r, g, b]: Rgb, alpha = 1) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = alpha * 255;
  }
  over(x: number, y: number, [r, g, b]: Rgb, alpha: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const under = this.data[i + 3]! / 255;
    const all = alpha + under * (1 - alpha);
    if (all <= 0) return;
    const part = (now: number, next: number) => (next * alpha + now * under * (1 - alpha)) / all;
    this.data[i] = part(this.data[i]!, r);
    this.data[i + 1] = part(this.data[i + 1]!, g);
    this.data[i + 2] = part(this.data[i + 2]!, b);
    this.data[i + 3] = all * 255;
  }
}

export type Paint = (frame: Frame, tick: number) => void;

export function shade(frame: Frame, set: Rgb[], x: number, y: number, strength: number, alpha = 1) {
  const level = Math.max(0, Math.min(1, strength)) * set.length;
  const whole = Math.floor(level);
  const step = whole + (pass8(x, y, level - whole) ? 1 : 0);
  if (step) frame.dot(x, y, set[Math.min(set.length, step) - 1]!, alpha);
  return step;
}

const beats = new Set<(tick: number) => void>();
let timer = 0;
let tick = 0;
const BEAT = 166;
export const still = () =>
  'still' in document.documentElement.dataset || matchMedia('(prefers-reduced-motion: reduce)').matches;
const now = () => Math.floor(performance.now() / BEAT);

function sync() {
  const run = beats.size > 0 && document.visibilityState === 'visible' && !still();
  if (run && !timer) {
    timer = window.setInterval(() => {
      tick = now();
      for (const beat of beats) beat(tick);
    }, BEAT);
  } else if (!run && timer) {
    clearInterval(timer);
    timer = 0;
  }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync);
export function onBeat(run: (tick: number) => void) {
  beats.add(run);
  sync();
  return () => {
    beats.delete(run);
    sync();
  };
}
export const beatsPerSecond = 1000 / BEAT;

export function mount(host: HTMLElement, painter: () => Paint, live: boolean, cell = 2, zoom = 1) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'dither';
  host.append(canvas);
  const context = canvas.getContext('2d');
  let image: ImageData | null = null;
  let box = { w: 0, h: 0 };

  const draw = () => {
    if (!context || !image) return;
    image.data.fill(0);
    painter()(new Frame(image, image.width, image.height), tick);
    context.putImageData(image, 0, 0);
  };
  const fit = () => {
    if (!context || box.w < 1 || box.h < 1) return;
    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(1, Math.round(cell * dpr)) / dpr / zoom;
    const w = Math.max(1, Math.ceil(box.w / size - 0.01));
    const h = Math.max(1, Math.ceil(box.h / size - 0.01));
    if (image?.width === w && image.height === h) return;
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w * size}px`;
    canvas.style.height = `${h * size}px`;
    image = context.createImageData(w, h);
    draw();
  };
  const sizes = new ResizeObserver((entries) => {
    const rect = entries.at(-1)?.contentRect;
    if (!rect) return;
    box = { w: rect.width, h: rect.height };
    fit();
  });
  sizes.observe(host);

  let off: (() => void) | null = null;
  const seen = live
    ? new IntersectionObserver((entries) => {
        const visible = entries.at(-1)?.isIntersecting ?? false;
        if (visible && !off) off = onBeat(draw);
        else if (!visible && off) {
          off();
          off = null;
        }
      })
    : null;
  seen?.observe(host);

  return {
    draw,
    stop() {
      sizes.disconnect();
      seen?.disconnect();
      off?.();
      canvas.remove();
    },
  };
}
